param(
    [Parameter(Mandatory = $true)][string[]]$InputPath,
    [string]$OutputDir,
    [int]$Tolerance = 60
)

# Cuts an art asset out of its flat background and saves a transparent PNG next to it (or in -OutputDir).
# The background is whatever touches the image border: chroma-key green, a flat light colour, or pixels
# that are already transparent. Only background connected to the border is removed, so enclosed areas
# of similar colour (green felt inside a table rail, a cream blouse inside a cardigan) are kept.
# Green screens also get their green spill pulled out of the pixels along the cut.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$references = @(
    [System.Drawing.Bitmap].Assembly.Location
    [System.Drawing.Rectangle].Assembly.Location
) + @(Get-ChildItem -LiteralPath $PSHOME -Filter 'System.Private.Windows*.dll' | Select-Object -ExpandProperty FullName)

if (-not ('ChromaCut' -as [type])) {
Add-Type -ReferencedAssemblies $references -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class ChromaCut
{
    // Returns [removed, despilled, total, mode] where mode 0 = transparent, 1 = green screen, 2 = flat colour.
    public static int[] Cut(string input, string output, int tolerance)
    {
        using (var source = new Bitmap(input))
        using (var bitmap = source.Clone(new Rectangle(0, 0, source.Width, source.Height), PixelFormat.Format32bppArgb))
        {
            int w = bitmap.Width, h = bitmap.Height;
            var data = bitmap.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            var px = new int[w * h];
            Marshal.Copy(data.Scan0, px, 0, px.Length);

            // Background colour: the most common opaque colour among the border pixels.
            int transparentBorder = 0, borderCount = 0;
            var bins = new int[4096];
            var sums = new long[4096 * 3];
            for (int i = 0; i < px.Length; i++)
            {
                int x = i % w, y = i / w;
                if (x != 0 && y != 0 && x != w - 1 && y != h - 1) continue;
                borderCount++;
                int a = (px[i] >> 24) & 255;
                if (a < 128) { transparentBorder++; continue; }
                int r = (px[i] >> 16) & 255, g = (px[i] >> 8) & 255, b = px[i] & 255;
                int bin = (r >> 4) << 8 | (g >> 4) << 4 | (b >> 4);
                bins[bin]++; sums[bin * 3] += r; sums[bin * 3 + 1] += g; sums[bin * 3 + 2] += b;
            }
            int best = 0;
            for (int i = 1; i < bins.Length; i++) if (bins[i] > bins[best]) best = i;
            int br = 0, bg = 0, bb = 0;
            if (bins[best] > 0) { br = (int)(sums[best * 3] / bins[best]); bg = (int)(sums[best * 3 + 1] / bins[best]); bb = (int)(sums[best * 3 + 2] / bins[best]); }
            int mode = transparentBorder * 2 > borderCount ? 0 : (bg > 150 && bg - br > 100 && bg - bb > 100 ? 1 : 2);

            Func<int, bool> isBackground = argb =>
            {
                int a = (argb >> 24) & 255;
                if (a < 128) return true;
                if (mode == 0) return false;
                int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
                if (mode == 1) return g > 140 && g - r > 70 && g - b > 70;
                return Math.Abs(r - br) + Math.Abs(g - bg) + Math.Abs(b - bb) < tolerance;
            };

            // Flood fill from the border; a pixel is marked when it is queued, so the queue never exceeds w*h.
            var keyed = new bool[w * h];
            var queue = new int[w * h];
            int head = 0, tail = 0;
            for (int i = 0; i < px.Length; i++)
            {
                int x = i % w, y = i / w;
                if ((x == 0 || y == 0 || x == w - 1 || y == h - 1) && isBackground(px[i])) { keyed[i] = true; queue[tail++] = i; }
            }
            while (head < tail)
            {
                int i = queue[head++];
                int x = i % w, y = i / w;
                int[] next = { x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1 };
                foreach (int n in next)
                {
                    if (n < 0 || keyed[n] || !isBackground(px[n])) continue;
                    keyed[n] = true;
                    queue[tail++] = n;
                }
            }

            int despilled = 0;
            for (int i = 0; i < px.Length; i++)
            {
                if (keyed[i]) { px[i] = 0; continue; }
                if (mode != 1) continue;
                int x = i % w, y = i / w;
                bool edge = (x > 0 && keyed[i - 1]) || (x < w - 1 && keyed[i + 1]) || (y > 0 && keyed[i - w]) || (y < h - 1 && keyed[i + w]);
                if (!edge) continue;
                int r = (px[i] >> 16) & 255, g = (px[i] >> 8) & 255, b = px[i] & 255;
                int limit = Math.Max(r, b);
                if (g > limit) { despilled++; px[i] = unchecked((int)0xFF000000) | r << 16 | limit << 8 | b; }
            }
            Marshal.Copy(px, 0, data.Scan0, px.Length);
            bitmap.UnlockBits(data);
            bitmap.Save(output, ImageFormat.Png);
            return new[] { tail, despilled, w * h, mode };
        }
    }
}
'@
}

$modes = @('transparent', 'green screen', 'flat colour')
foreach ($path in $InputPath) {
    $file = (Resolve-Path -LiteralPath $path).Path
    $dir = if ($OutputDir) { $OutputDir } else { Split-Path -Parent $file }
    New-Item -ItemType Directory -Force $dir | Out-Null
    $name = [IO.Path]::GetFileNameWithoutExtension($file) -replace '-chroma$', ''
    $target = Join-Path $dir "$name-cutout.png"
    $result = [ChromaCut]::Cut($file, $target, $Tolerance)
    Write-Host ("{0,-28} {1,-12} removed {2,5:N1}%  despilled {3}" -f "$name-cutout.png", $modes[$result[3]], ($result[0] * 100.0 / $result[2]), $result[1])
}
