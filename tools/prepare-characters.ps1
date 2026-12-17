param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot))

# Builds the character atlas from the v13 sheets in art-source\v13-mockup-style (chunky pixel style of the
# reference mockup). Row 0: each regular's front pose (also used for portraits) plus the dealer. Row 1: each
# regular's three-quarter pose (facing right) plus the empty chair. Row 2: the J/Q/K card portraits.
# The browser reduces these sprites further to the room's pixel size at runtime, so near and far seats
# share the same chunky pixel grid.
# Every painting is keyed off its flat magenta background (or its transparent pixels), reduced by the same 5:1 factor (one sprite
# pixel per 5x5 block, using the block's dominant colour so outlines stay crisp), and bottom-aligned
# in equal cells so relative sizes are preserved: the baby dragon stays smaller than the humans.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$references = @(
    [System.Drawing.Bitmap].Assembly.Location
    [System.Drawing.Rectangle].Assembly.Location
) + @(Get-ChildItem -LiteralPath $PSHOME -Filter 'System.Private.Windows*.dll' | Select-Object -ExpandProperty FullName)

Add-Type -ReferencedAssemblies $references -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class CharacterBuilder
{
    public static bool IsKey(int r, int g, int b)
    {
        return r - g > 80 && b - g > 80 && Math.Abs(r - b) < 90;
    }

    public static int[] Read(string path, out int width, out int height)
    {
        using (var source = new Bitmap(path))
        using (var bitmap = source.Clone(new Rectangle(0, 0, source.Width, source.Height), PixelFormat.Format32bppArgb))
        {
            width = bitmap.Width;
            height = bitmap.Height;
            var data = bitmap.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            var pixels = new int[width * height];
            Marshal.Copy(data.Scan0, pixels, 0, pixels.Length);
            bitmap.UnlockBits(data);
            return pixels;
        }
    }

    // Returns the reduced sprite as ARGB pixels (transparent where the block is mostly background).
    public static int[] Reduce(int[] pixels, int width, int height, int factor, out int outWidth, out int outHeight)
    {
        outWidth = width / factor;
        outHeight = height / factor;
        var result = new int[outWidth * outHeight];
        var bins = new int[4096];
        var sums = new int[4096 * 3];
        for (int oy = 0; oy < outHeight; oy++)
        {
            for (int ox = 0; ox < outWidth; ox++)
            {
                int foreground = 0;
                Array.Clear(bins, 0, bins.Length);
                Array.Clear(sums, 0, sums.Length);
                int best = -1;
                for (int dy = 0; dy < factor; dy++)
                {
                    for (int dx = 0; dx < factor; dx++)
                    {
                        int argb = pixels[(oy * factor + dy) * width + ox * factor + dx];
                        int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
                        if ((argb >> 24 & 255) < 128 || IsKey(r, g, b)) continue;
                        foreground++;
                        int bin = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
                        bins[bin]++;
                        sums[bin * 3] += r; sums[bin * 3 + 1] += g; sums[bin * 3 + 2] += b;
                        if (best < 0 || bins[bin] > bins[best]) best = bin;
                    }
                }
                if (foreground * 2 < factor * factor) continue;
                int count = bins[best];
                result[oy * outWidth + ox] = unchecked((int)0xFF000000) | (sums[best * 3] / count) << 16 | (sums[best * 3 + 1] / count) << 8 | (sums[best * 3 + 2] / count);
            }
        }
        return result;
    }

    public static int[] Bounds(int[] sprite, int width, int height)
    {
        int left = width, top = height, right = -1, bottom = -1;
        for (int y = 0; y < height; y++)
            for (int x = 0; x < width; x++)
                if ((sprite[y * width + x] >> 24 & 255) != 0)
                {
                    left = Math.Min(left, x); right = Math.Max(right, x);
                    top = Math.Min(top, y); bottom = Math.Max(bottom, y);
                }
        return new[] { left, top, right, bottom };
    }

    // Horizontal centre of the torso: mean x of opaque pixels in the lowest rows.
    public static double WaistCenter(int[] sprite, int width, int[] box)
    {
        double sum = 0; int count = 0;
        int rows = Math.Max(4, (box[3] - box[1]) / 10);
        for (int y = box[3] - rows; y <= box[3]; y++)
            for (int x = box[0]; x <= box[2]; x++)
                if ((sprite[y * width + x] >> 24 & 255) != 0) { sum += x; count++; }
        return sum / Math.Max(1, count);
    }

    // Horizontal centre of the head: mean x of opaque pixels in a band below the top of the sprite.
    public static double HeadCenter(int[] sprite, int width, int[] box, double from, double to)
    {
        double sum = 0; int count = 0;
        int height = box[3] - box[1] + 1;
        for (int y = box[1] + (int)(height * from); y <= box[1] + (int)(height * to); y++)
            for (int x = box[0]; x <= box[2]; x++)
                if ((sprite[y * width + x] >> 24 & 255) != 0) { sum += x; count++; }
        return sum / Math.Max(1, count);
    }

    public static void Blit(int[] atlas, int atlasWidth, int[] sprite, int width, int[] box, int destX, int destY)
    {
        for (int y = box[1]; y <= box[3]; y++)
            for (int x = box[0]; x <= box[2]; x++)
            {
                int argb = sprite[y * width + x];
                if ((argb >> 24 & 255) == 0) continue;
                atlas[(destY + y - box[1]) * atlasWidth + destX + x - box[0]] = argb;
            }
    }

    public static bool IsBackground(int argb)
    {
        if ((argb >> 24 & 255) < 128) return true;
        return IsKey((argb >> 16) & 255, (argb >> 8) & 255, argb & 255);
    }

    // Splits a pose sheet into its poses: columns that contain the character, separated by empty gaps.
    // Returns [left, top, right, bottom] per pose, in source pixels, merged down to `count` poses.
    public static int[] SplitPoses(int[] pixels, int width, int height, int count)
    {
        var columns = new int[width];
        for (int y = 0; y < height; y++)
            for (int x = 0; x < width; x++)
                if (!IsBackground(pixels[y * width + x])) columns[x]++;
        var starts = new int[width];
        var ends = new int[width];
        int runCount = 0, start = -1;
        for (int x = 0; x <= width; x++)
        {
            bool filled = x < width && columns[x] >= 3;
            if (filled && start < 0) start = x;
            if (!filled && start >= 0) { if (x - start >= 8) { starts[runCount] = start; ends[runCount] = x - 1; runCount++; } start = -1; }
        }
        // Small specks (a guitar headstock, a held card) can leave extra runs; merge across the narrowest gaps.
        while (runCount > count)
        {
            int best = 1;
            for (int i = 2; i < runCount; i++)
                if (starts[i] - ends[i - 1] < starts[best] - ends[best - 1]) best = i;
            ends[best - 1] = ends[best];
            for (int i = best; i < runCount - 1; i++) { starts[i] = starts[i + 1]; ends[i] = ends[i + 1]; }
            runCount--;
        }
        if (runCount != count) throw new Exception("Expected " + count + " poses but found " + runCount + ".");
        var boxes = new int[count * 4];
        for (int i = 0; i < count; i++)
        {
            int left = starts[i], right = ends[i], top = height, bottom = -1;
            for (int y = 0; y < height; y++)
            {
                int filled = 0;
                for (int x = left; x <= right; x++) if (!IsBackground(pixels[y * width + x])) filled++;
                if (filled >= 2) { top = Math.Min(top, y); bottom = Math.Max(bottom, y); }
            }
            boxes[i * 4] = left; boxes[i * 4 + 1] = top; boxes[i * 4 + 2] = right; boxes[i * 4 + 3] = bottom;
        }
        return boxes;
    }

    // Like Reduce, but over one region and with a fractional block size, so poses drawn at different
    // scales in different sheets can be brought to the same sprite height.
    public static int[] ReduceRegion(int[] pixels, int width, int left, int top, int right, int bottom, double factor, out int outWidth, out int outHeight)
    {
        outWidth = (int)Math.Floor((right - left + 1) / factor);
        outHeight = (int)Math.Floor((bottom - top + 1) / factor);
        var result = new int[outWidth * outHeight];
        var bins = new int[4096];
        var sums = new int[4096 * 3];
        for (int oy = 0; oy < outHeight; oy++)
        {
            int y0 = top + (int)Math.Floor(oy * factor), y1 = Math.Max(y0 + 1, top + (int)Math.Floor((oy + 1) * factor));
            for (int ox = 0; ox < outWidth; ox++)
            {
                int x0 = left + (int)Math.Floor(ox * factor), x1 = Math.Max(x0 + 1, left + (int)Math.Floor((ox + 1) * factor));
                int foreground = 0, total = 0, best = -1;
                Array.Clear(bins, 0, bins.Length);
                Array.Clear(sums, 0, sums.Length);
                for (int y = y0; y < y1; y++)
                    for (int x = x0; x < x1; x++)
                    {
                        total++;
                        int argb = pixels[y * width + x];
                        if (IsBackground(argb)) continue;
                        foreground++;
                        int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
                        int bin = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
                        bins[bin]++;
                        sums[bin * 3] += r; sums[bin * 3 + 1] += g; sums[bin * 3 + 2] += b;
                        if (best < 0 || bins[bin] > bins[best]) best = bin;
                    }
                if (foreground * 2 < total) continue;
                int count = bins[best];
                result[oy * outWidth + ox] = unchecked((int)0xFF000000) | (sums[best * 3] / count) << 16 | (sums[best * 3 + 1] / count) << 8 | (sums[best * 3 + 2] / count);
            }
        }
        return result;
    }

    public static void Save(int[] pixels, int width, int height, string path)
    {
        using (var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        {
            var data = bitmap.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            Marshal.Copy(pixels, 0, data.Scan0, pixels.Length);
            bitmap.UnlockBits(data);
            bitmap.Save(path, ImageFormat.Png);
        }
    }

    public static void SavePreview(int[] atlas, int width, int height, int scale, int[] faces, string path)
    {
        using (var bitmap = new Bitmap(width * scale, height * scale, PixelFormat.Format32bppArgb))
        using (var g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.FromArgb(255, 28, 22, 20));
            for (int y = 0; y < height; y++)
                for (int x = 0; x < width; x++)
                {
                    int argb = atlas[y * width + x];
                    if ((argb >> 24 & 255) == 0) continue;
                    using (var brush = new SolidBrush(Color.FromArgb(argb)))
                        g.FillRectangle(brush, x * scale, y * scale, scale, scale);
                }
            using (var pen = new Pen(Color.FromArgb(255, 120, 230, 210), 2))
                for (int i = 0; i < faces.Length; i += 3)
                    g.DrawRectangle(pen, faces[i] * scale, faces[i + 1] * scale, faces[i + 2] * scale, faces[i + 2] * scale);
            bitmap.Save(path, ImageFormat.Png);
        }
    }
}
'@

$source = Join-Path $ProjectRoot 'art-source\v13-mockup-style'
$output = Join-Path $ProjectRoot 'public\assets\characters'
$preview = Join-Path $ProjectRoot 'art-previews\v13-mockup-style'
New-Item -ItemType Directory -Force $output, $preview | Out-Null

# Display metadata lives in public\shared.mjs (CHARACTERS); the order here must match it.
$characters = @(
    @{ id = 'photographer'; file = '01-photographer.png' }
    @{ id = 'barista'; file = '02-barista.png' }
    @{ id = 'captain'; file = '03-captain.png' }
    @{ id = 'nurse'; file = '04-nurse.png' }
    @{ id = 'musician'; file = '05-musician.png' }
    @{ id = 'bookseller'; file = '06-bookseller.png' }
    @{ id = 'cardplayer'; file = '07-cardplayer.png' }
    @{ id = 'student'; file = '08-student.png' }
)
$poseHeight = 200

function Read-Sheet($file, $count, $targetHeight, $referenceIndex = 0) {
    $width = 0; $height = 0
    $pixels = [CharacterBuilder]::Read((Join-Path $source $file), [ref]$width, [ref]$height)
    $boxes = [CharacterBuilder]::SplitPoses($pixels, $width, $height, $count)
    $factor = ($boxes[$referenceIndex * 4 + 3] - $boxes[$referenceIndex * 4 + 1] + 1) / $targetHeight
    for ($index = 0; $index -lt $count; $index++) {
        $w = 0; $h = 0
        $sprite = [CharacterBuilder]::ReduceRegion($pixels, $width, $boxes[$index * 4], $boxes[$index * 4 + 1], $boxes[$index * 4 + 2], $boxes[$index * 4 + 3], $factor, [ref]$w, [ref]$h)
        $box = [CharacterBuilder]::Bounds($sprite, $w, $h)
        $poseW = $box[2] - $box[0] + 1; $poseH = $box[3] - $box[1] + 1
        $headX = [CharacterBuilder]::HeadCenter($sprite, $w, $box, 0.02, 0.24)
        [pscustomobject]@{ Sprite = $sprite; Width = $w; Box = $box; W = $poseW; H = $poseH; HeadX = $headX - $box[0] }
    }
}

$people = foreach ($character in $characters) {
    $poses = @(Read-Sheet $character.file 2 $poseHeight)
    [pscustomobject]@{ Id = $character.id; Front = $poses[0]; Quarter = $poses[1] }
}
# The dealer stands, so she is drawn a little taller than the seated regulars; the chair shares her scale.
$dealerSheet = @(Read-Sheet '09-dealer-chair.png' 2 ($poseHeight * 1.05))
$courts = @(Read-Sheet '10-court-cards.png' 3 72 1)

$rows = @(
    @(@($people | ForEach-Object { $_.Front }) + $dealerSheet[0]),
    @(@($people | ForEach-Object { $_.Quarter }) + $dealerSheet[1]),
    $courts
)
$rowHeights = foreach ($row in $rows) { ($row | ForEach-Object { $_.H } | Measure-Object -Maximum).Maximum + 2 }
$atlasWidth = [int](($rows | ForEach-Object { ($_ | ForEach-Object { $_.W + 2 } | Measure-Object -Sum).Sum } | Measure-Object -Maximum).Maximum)
$atlasHeight = [int](($rowHeights | Measure-Object -Sum).Sum)
$atlas = New-Object int[] ($atlasWidth * $atlasHeight)
$rects = @(@(), @(), @())
$rowTop = 0
for ($r = 0; $r -lt $rows.Count; $r++) {
    $cursor = 0
    $placed = foreach ($item in $rows[$r]) {
        $destY = $rowTop + $rowHeights[$r] - 1 - $item.H
        [CharacterBuilder]::Blit($atlas, $atlasWidth, $item.Sprite, $item.Width, $item.Box, $cursor, $destY)
        # [x, y, width, height, head anchor 0..1 across the sprite]
        , @($cursor, $destY, $item.W, $item.H, [Math]::Round($item.HeadX / $item.W, 3))
        $cursor += $item.W + 2
    }
    $rects[$r] = @($placed)
    $rowTop += $rowHeights[$r]
}

$faces = New-Object System.Collections.Generic.List[int]
$entries = for ($index = 0; $index -lt $people.Count; $index++) {
    $front = $rects[0][$index]
    # Face crop: a square on the head, which fills the top of the front pose.
    $size = [int][Math]::Round($front[3] * 0.4)
    $faceX = [int][Math]::Round($front[0] + $front[4] * $front[2] - $size / 2)
    $faceX = [Math]::Max($front[0], [Math]::Min($front[0] + $front[2] - $size, $faceX))
    $faces.AddRange([int[]]@($faceX, $front[1], $size))
    [ordered]@{ id = $people[$index].Id; front = $front; quarter = $rects[1][$index]; face = @($faceX, $front[1], $size) }
}
$dealer = $rects[0][$people.Count]
$chair = $rects[1][$people.Count]
$courtRects = [ordered]@{ J = $rects[2][0]; Q = $rects[2][1]; K = $rects[2][2] }

[CharacterBuilder]::Save($atlas, $atlasWidth, $atlasHeight, (Join-Path $output 'characters.png'))
[CharacterBuilder]::SavePreview($atlas, $atlasWidth, $atlasHeight, 2, $faces.ToArray(), (Join-Path $preview 'character-atlas-x2.png'))
$json = [ordered]@{ image = 'characters.png'; poseHeight = $poseHeight; characters = @($entries); dealer = $dealer; chair = $chair; courts = $courtRects } | ConvertTo-Json -Depth 6 -Compress
[IO.File]::WriteAllText((Join-Path $output 'characters.json'), $json, [Text.UTF8Encoding]::new($false))
Write-Host "Atlas $atlasWidth x $atlasHeight, rows $($rowHeights -join '/')"
$entries | ForEach-Object { Write-Host ("{0,-12} front {1} quarter {2}" -f $_.id, ($_.front -join ','), ($_.quarter -join ',')) }
Write-Host "dealer $($dealer -join ',')  chair $($chair -join ',')  courts J $($courtRects.J -join ',') Q $($courtRects.Q -join ',') K $($courtRects.K -join ',')"