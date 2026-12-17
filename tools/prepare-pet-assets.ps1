param(
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$drawingReferences = @(
    [System.Drawing.Bitmap].Assembly.Location
    [System.Drawing.Rectangle].Assembly.Location
) + @(Get-ChildItem -LiteralPath $PSHOME -Filter 'System.Private.Windows*.dll' | Select-Object -ExpandProperty FullName)
Add-Type -ReferencedAssemblies $drawingReferences -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class PetAssetBuilder
{
    private static Bitmap Load(string path)
    {
        using (var original = new Bitmap(path))
        {
            var bitmap = new Bitmap(original.Width, original.Height, PixelFormat.Format32bppArgb);
            using (var graphics = Graphics.FromImage(bitmap))
            {
                graphics.CompositingMode = CompositingMode.SourceCopy;
                graphics.DrawImageUnscaled(original, 0, 0);
            }
            return bitmap;
        }
    }

    private static byte[] Read(Bitmap bitmap)
    {
        var area = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
        var data = bitmap.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var pixels = new byte[bitmap.Width * bitmap.Height * 4];
            for (int y = 0; y < bitmap.Height; y++)
                Marshal.Copy(IntPtr.Add(data.Scan0, y * data.Stride), pixels, y * bitmap.Width * 4, bitmap.Width * 4);
            return pixels;
        }
        finally { bitmap.UnlockBits(data); }
    }

    private static void Write(Bitmap bitmap, byte[] pixels)
    {
        var area = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
        var data = bitmap.LockBits(area, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        try
        {
            for (int y = 0; y < bitmap.Height; y++)
                Marshal.Copy(pixels, y * bitmap.Width * 4, IntPtr.Add(data.Scan0, y * data.Stride), bitmap.Width * 4);
        }
        finally { bitmap.UnlockBits(data); }
    }

    private static Rectangle Bounds(byte[] pixels, int width, Rectangle region)
    {
        int left = region.Right, top = region.Bottom, right = -1, bottom = -1;
        for (int y = region.Top; y < region.Bottom; y++)
        {
            for (int x = region.Left; x < region.Right; x++)
            {
                if (pixels[(y * width + x) * 4 + 3] < 96) continue;
                left = Math.Min(left, x); top = Math.Min(top, y);
                right = Math.Max(right, x); bottom = Math.Max(bottom, y);
            }
        }
        if (right - left < 12 || bottom - top < 12)
            throw new InvalidOperationException("A sprite frame is empty or too small.");
        return Rectangle.FromLTRB(Math.Max(region.Left, left - 2), Math.Max(region.Top, top - 2),
            Math.Min(region.Right, right + 3), Math.Min(region.Bottom, bottom + 3));
    }

    public static void Atlas(string source, string destination, int columns, int rows,
        int cellWidth, int cellHeight, bool commonScale, int[] columnEdges)
    {
        using (var image = Load(source))
        {
            var pixels = Read(image);
            for (int p = 0; p < pixels.Length; p += 4)
            {
                int blue = pixels[p], green = pixels[p + 1], red = pixels[p + 2], alpha = pixels[p + 3];
                bool chroma = green > 70 && green - Math.Max(red, blue) > 45;
                if (alpha < 64 || chroma)
                {
                    pixels[p] = pixels[p + 1] = pixels[p + 2] = pixels[p + 3] = 0;
                }
                else if (alpha > 247) pixels[p + 3] = 255;
            }
            Write(image, pixels);
            var bounds = new Rectangle[columns * rows];
            int maxWidth = 0, maxHeight = 0;
            for (int index = 0; index < bounds.Length; index++)
            {
                int column = index % columns, row = index / columns;
                int left = columnEdges == null ? column * image.Width / columns : columnEdges[column];
                int right = columnEdges == null ? (column + 1) * image.Width / columns : columnEdges[column + 1];
                var region = Rectangle.FromLTRB(left, row * image.Height / rows, right, (row + 1) * image.Height / rows);
                bounds[index] = Bounds(pixels, image.Width, region);
                maxWidth = Math.Max(maxWidth, bounds[index].Width);
                maxHeight = Math.Max(maxHeight, bounds[index].Height);
            }
            using (var atlas = new Bitmap(columns * cellWidth, rows * cellHeight, PixelFormat.Format32bppArgb))
            using (var graphics = Graphics.FromImage(atlas))
            {
                graphics.Clear(Color.Transparent);
                graphics.CompositingMode = CompositingMode.SourceCopy;
                graphics.InterpolationMode = InterpolationMode.NearestNeighbor;
                graphics.PixelOffsetMode = PixelOffsetMode.Half;
                for (int index = 0; index < bounds.Length; index++)
                {
                    var box = bounds[index];
                    float scale = Math.Min((cellWidth - 8f) / (commonScale ? maxWidth : box.Width),
                        (cellHeight - 8f) / (commonScale ? maxHeight : box.Height));
                    int width = Math.Max(1, (int)Math.Round(box.Width * scale));
                    int height = Math.Max(1, (int)Math.Round(box.Height * scale));
                    int x = index % columns * cellWidth + (cellWidth - width) / 2;
                    int y = index / columns * cellHeight + cellHeight - 4 - height;
                    graphics.DrawImage(image, new Rectangle(x, y, width, height), box, GraphicsUnit.Pixel);
                }
                atlas.Save(destination, ImageFormat.Png);
            }
        }
    }

    public static void CleanPlate(string originalPath, string emptyPath, string destination)
    {
        using (var original = Load(originalPath))
        using (var edited = Load(emptyPath))
        using (var aligned = new Bitmap(original.Width, original.Height, PixelFormat.Format32bppArgb))
        {
            using (var graphics = Graphics.FromImage(aligned))
            {
                graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                graphics.DrawImage(edited, new Rectangle(0, 0, aligned.Width, aligned.Height));
            }
            var pixels = Read(original);
            var clean = Read(aligned);
            var patches = new[] { new Rectangle(1270, 559, 209, 113), new Rectangle(1325, 727, 284, 174) };
            foreach (var patch in patches)
            {
                for (int y = patch.Top; y < patch.Bottom; y++)
                {
                    for (int x = patch.Left; x < patch.Right; x++)
                    {
                        int edge = Math.Min(Math.Min(x - patch.Left, patch.Right - 1 - x),
                            Math.Min(y - patch.Top, patch.Bottom - 1 - y));
                        double blend = Math.Min(1, edge / 8.0);
                        int p = (y * original.Width + x) * 4;
                        for (int c = 0; c < 3; c++)
                            pixels[p + c] = (byte)Math.Round(pixels[p + c] * (1 - blend) + clean[p + c] * blend);
                    }
                }
            }
            Write(original, pixels);
            original.Save(destination, ImageFormat.Png);
        }
    }

    public static void RemoveFerry(string destination, string cleanSource)
    {
        using (var original = Load(destination))
        using (var edited = Load(cleanSource))
        using (var aligned = new Bitmap(original.Width, original.Height, PixelFormat.Format32bppArgb))
        {
            using (var graphics = Graphics.FromImage(aligned))
                graphics.DrawImage(edited, new Rectangle(0, 0, aligned.Width, aligned.Height));
            var pixels = Read(original);
            var clean = Read(aligned);
            var patch = new Rectangle(605, 390, 145, 94);
            for (int y = patch.Top; y < patch.Bottom; y++)
            {
                for (int x = patch.Left; x < patch.Right; x++)
                {
                    int edge = Math.Min(Math.Min(x - patch.Left, patch.Right - 1 - x),
                        Math.Min(y - patch.Top, patch.Bottom - 1 - y));
                    double blend = Math.Min(1, edge / 8.0);
                    int p = (y * original.Width + x) * 4;
                    for (int c = 0; c < 3; c++)
                        pixels[p + c] = (byte)Math.Round(pixels[p + c] * (1 - blend) + clean[p + c] * blend);
                }
            }
            Write(original, pixels);
            original.Save(destination, ImageFormat.Png);
        }
    }

    public static void Grade(string path, int cellWidth, double[] exposure, double saturation)
    {
        using (var image = Load(path))
        {
            var pixels = Read(image);
            for (int y = 0; y < image.Height; y++)
            {
                for (int x = 0; x < image.Width; x++)
                {
                    int p = (y * image.Width + x) * 4;
                    if (pixels[p + 3] == 0) continue;
                    double blue = pixels[p], green = pixels[p + 1], red = pixels[p + 2];
                    double luma = red * 0.2126 + green * 0.7152 + blue * 0.0722;
                    double strength = exposure[Math.Min(exposure.Length - 1, x / cellWidth)];
                    double cool = (1 - luma / 255.0) * 5;
                    pixels[p] = (byte)Math.Clamp(Math.Round((luma + (blue - luma) * saturation) * strength + cool), 0, 255);
                    pixels[p + 1] = (byte)Math.Clamp(Math.Round((luma + (green - luma) * saturation) * strength + cool * 0.25), 0, 255);
                    pixels[p + 2] = (byte)Math.Clamp(Math.Round((luma + (red - luma) * saturation) * strength + 1), 0, 255);
                }
            }
            Write(image, pixels);
            image.Save(path, ImageFormat.Png);
        }
    }

    public static string CityLights(string path)
    {
        using (var image = Load(path))
        {
            var pixels = Read(image);
            var regions = new[] {
                new Rectangle(720, 275, 290, 125), new Rectangle(1085, 205, 285, 195),
                new Rectangle(1410, 280, 118, 120), new Rectangle(580, 478, 460, 58)
            };
            var json = new System.Text.StringBuilder("[");
            int count = 0;
            foreach (var region in regions)
            {
                for (int y = region.Top; y < region.Bottom - 4; y += 9)
                {
                    for (int x = region.Left; x < region.Right - 4; x += 7)
                    {
                        if (((x * 31 + y * 17) & 3) != 0) continue;
                        int best = -1, bestScore = 0, bestX = 0, bestY = 0;
                        for (int dy = 0; dy < 6; dy++)
                        {
                            for (int dx = 0; dx < 5; dx++)
                            {
                                int p = ((y + dy) * image.Width + x + dx) * 4;
                                int b = pixels[p], g = pixels[p + 1], r = pixels[p + 2];
                                int score = r + g - b;
                                if (r > 110 && g > 65 && r > g * 1.08 && g > b * 1.1 && score > bestScore)
                                {
                                    best = p; bestScore = score; bestX = x + dx; bestY = y + dy;
                                }
                            }
                        }
                        if (best < 0) continue;
                        if (count++ > 0) json.Append(',');
                        json.Append('[').Append(bestX).Append(',').Append(bestY).Append(',')
                            .Append(pixels[best + 2]).Append(',').Append(pixels[best + 1]).Append(',')
                            .Append(pixels[best]).Append(']');
                    }
                }
            }
            return json.Append(']').ToString();
        }
    }
}
'@

$source = Join-Path $ProjectRoot 'art-source'
$output = Join-Path $ProjectRoot 'public\assets'
[PetAssetBuilder]::Atlas(
    (Join-Path $source 'pets-idle-source.png'), (Join-Path $output 'pets-idle.png'),
    3, 1, 256, 160, $false, [int[]]@(0, 608, 1238, 2046))
[PetAssetBuilder]::Atlas(
    (Join-Path $source 'shiba-source.png'), (Join-Path $output 'pets-shiba.png'),
    3, 2, 128, 128, $true, $null)
[PetAssetBuilder]::Atlas(
    (Join-Path $source 'yorkie-source.png'), (Join-Path $output 'pets-yorkie.png'),
    2, 2, 96, 96, $true, $null)
[PetAssetBuilder]::CleanPlate(
    (Join-Path $source 'cafe-original.png'), (Join-Path $source 'cafe-empty-source.png'),
    (Join-Path $output 'seattle-cafe-pet-free.png'))
[PetAssetBuilder]::RemoveFerry(
    (Join-Path $output 'seattle-cafe-pet-free.png'), (Join-Path $source 'cafe-no-ferry-source.png'))
[PetAssetBuilder]::Atlas(
    (Join-Path $source 'scene-props-source.png'), (Join-Path $output 'cafe-cat-tree.png'),
    1, 1, 192, 256, $false, [int[]]@(0, 780))
[PetAssetBuilder]::Atlas(
    (Join-Path $source 'scene-props-source.png'), (Join-Path $output 'cafe-ferry.png'),
    1, 1, 128, 48, $false, [int[]]@(780, 1672))
[PetAssetBuilder]::Grade((Join-Path $output 'pets-idle.png'), 256, [double[]]@(0.76, 0.82, 0.73), 0.77)
[PetAssetBuilder]::Grade((Join-Path $output 'pets-shiba.png'), 128, [double[]]@(0.74), 0.8)
[PetAssetBuilder]::Grade((Join-Path $output 'pets-yorkie.png'), 96, [double[]]@(0.8), 0.77)
[PetAssetBuilder]::Grade((Join-Path $output 'cafe-cat-tree.png'), 192, [double[]]@(0.8), 0.78)
[PetAssetBuilder]::Grade((Join-Path $output 'cafe-ferry.png'), 128, [double[]]@(0.84), 0.86)
$lights = [PetAssetBuilder]::CityLights((Join-Path $output 'seattle-cafe-pet-free.png'))
[System.IO.File]::WriteAllText((Join-Path $output 'city-lights.json'), $lights, [System.Text.UTF8Encoding]::new($false))
Write-Output "Detected city window lights: $(($lights | ConvertFrom-Json).Count)"

$decoded = 0
foreach ($name in @('pets-idle.png', 'pets-shiba.png', 'pets-yorkie.png')) {
    $path = Join-Path $output $name
    $image = [System.Drawing.Bitmap]::new($path)
    try {
        $bytes = $image.Width * $image.Height * 4
        $decoded += $bytes
        [pscustomobject]@{
            File = $name
            Dimensions = "$($image.Width) x $($image.Height)"
            DiskBytes = (Get-Item -LiteralPath $path).Length
            DecodedRGBABytes = $bytes
        }
    }
    finally { $image.Dispose() }
}
Write-Output "Total pet texture memory: $decoded bytes ($([Math]::Round($decoded / 1MB, 2)) MiB), excluding the browser and render surfaces."
