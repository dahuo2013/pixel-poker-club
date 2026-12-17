param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot))

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$references = @(
    [System.Drawing.Bitmap].Assembly.Location
    [System.Drawing.Rectangle].Assembly.Location
) + @(Get-ChildItem -LiteralPath $PSHOME -Filter 'System.Private.Windows*.dll' | Select-Object -ExpandProperty FullName)

Add-Type -ReferencedAssemblies $references -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;

public static class UnifiedSceneBuilder
{
    public const int Width = 1280, Height = 720;

    public static Bitmap Load(string path)
    {
        using (var original = new Bitmap(path))
        {
            var result = new Bitmap(Width, Height, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(result))
            {
                g.CompositingMode = CompositingMode.SourceCopy;
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(original, new Rectangle(0, 0, Width, Height));
            }
            return result;
        }
    }

    private static byte[] Read(Bitmap image)
    {
        var data = image.LockBits(new Rectangle(0, 0, image.Width, image.Height),
            ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var pixels = new byte[image.Width * image.Height * 4];
            for (int y = 0; y < image.Height; y++)
                Marshal.Copy(IntPtr.Add(data.Scan0, y * data.Stride), pixels, y * image.Width * 4, image.Width * 4);
            return pixels;
        }
        finally { image.UnlockBits(data); }
    }

    private static void Save(string path, byte[] pixels, int width, int height)
    {
        using (var image = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        {
            var data = image.LockBits(new Rectangle(0, 0, width, height),
                ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            try
            {
                for (int y = 0; y < height; y++)
                    Marshal.Copy(pixels, y * width * 4, IntPtr.Add(data.Scan0, y * data.Stride), width * 4);
            }
            finally { image.UnlockBits(data); }
            image.Save(path, ImageFormat.Png);
        }
    }

    public static Rectangle Rect(int[] values)
    {
        return new Rectangle(values[0], values[1], values[2], values[3]);
    }

    public static double Atlas(string[] paths, string destination, int[] rectangle)
    {
        var region = Rect(rectangle);
        int atlasWidth = region.Width * paths.Length;
        var result = new byte[atlasWidth * region.Height * 4];
        byte[] master;
        using (var image = Load(paths[0])) master = Read(image);
        double seam = 0;
        int samples = 0;
        for (int frame = 0; frame < paths.Length; frame++)
        {
            byte[] pixels;
            using (var image = Load(paths[frame])) pixels = Read(image);
            for (int y = 0; y < region.Height; y++)
            {
                for (int x = 0; x < region.Width; x++)
                {
                    int source = ((region.Y + y) * Width + region.X + x) * 4;
                    int target = (y * atlasWidth + frame * region.Width + x) * 4;
                    int edge = Math.Min(Math.Min(x, region.Width - 1 - x), Math.Min(y, region.Height - 1 - y));
                    for (int c = 0; c < 3; c++)
                    {
                        result[target + c] = pixels[source + c];
                        if (frame > 0 && edge < 6) { seam += Math.Abs(pixels[source + c] - master[source + c]); samples++; }
                    }
                    result[target + 3] = (byte)Math.Round(Math.Min(1, edge / 4.0) * 255);
                }
            }
        }
        Save(destination, result, atlasWidth, region.Height);
        return samples == 0 ? 0 : seam / samples;
    }

    private static void BlendPatch(byte[] target, byte[] clean, Rectangle region)
    {
        for (int y = 0; y < region.Height; y++)
        {
            for (int x = 0; x < region.Width; x++)
            {
                int edge = Math.Min(Math.Min(x, region.Width - 1 - x), Math.Min(y, region.Height - 1 - y));
                double alpha = Math.Min(1, edge / 4.0);
                int p = ((region.Y + y) * Width + region.X + x) * 4;
                for (int c = 0; c < 3; c++)
                    target[p + c] = (byte)Math.Round(target[p + c] * (1 - alpha) + clean[p + c] * alpha);
            }
        }
    }

    private static double DifferenceAlpha(byte[] original, byte[] clean, int p)
    {
        double alpha = 0.1;
        for (int c = 0; c < 3; c++)
        {
            int difference = original[p + c] - clean[p + c];
            double needed = difference >= 0
                ? difference / Math.Max(1.0, 255 - clean[p + c])
                : -difference / Math.Max(1.0, clean[p + c]);
            alpha = Math.Max(alpha, needed);
        }
        return Math.Min(1, alpha);
    }

    private static void ExtractPixel(byte[] original, byte[] clean, int source, byte[] target, int offset)
    {
        double alpha = DifferenceAlpha(original, clean, source);
        int alphaByte = Math.Min(255, (int)Math.Ceiling(alpha * 255));
        alpha = alphaByte / 255.0;
        for (int c = 0; c < 3; c++)
            target[offset + c] = (byte)Math.Clamp(Math.Round((original[source + c] - clean[source + c] * (1 - alpha)) / alpha), 0, 255);
        target[offset + 3] = (byte)alphaByte;
    }

    public static double[] BaseAndEffects(string masterPath, string cleanPath, string output,
        int[] steamRectangle, int[] ferryRectangle, int[] boatPolygon)
    {
        byte[] original, clean;
        using (var image = Load(masterPath)) original = Read(image);
        using (var image = Load(cleanPath)) clean = Read(image);
        var background = (byte[])original.Clone();
        var steam = Rect(steamRectangle);
        var ferry = Rect(ferryRectangle);
        BlendPatch(background, clean, ferry);
        var steamPixels = new byte[steam.Width * steam.Height * 4];
        var candidates = new bool[steam.Width * steam.Height];
        var strong = new bool[candidates.Length];
        for (int y = 0; y < steam.Height; y++)
        {
            for (int x = 0; x < steam.Width; x++)
            {
                int p = ((steam.Y + y) * Width + steam.X + x) * 4;
                int b = original[p], g = original[p + 1], r = original[p + 2];
                int max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
                double oldLuma = r * 0.2126 + g * 0.7152 + b * 0.0722;
                double newLuma = clean[p + 2] * 0.2126 + clean[p + 1] * 0.7152 + clean[p] * 0.0722;
                int item = y * steam.Width + x;
                strong[item] = max > 40 && max - min < max * 0.34 && oldLuma - newLuma > 8;
                candidates[item] = max > 34 && max - min < max * 0.44 && oldLuma - newLuma > 2.5;
            }
        }
        int fixedTop = steam.Height, fixedBottom = -1;
        var structuralRows = new bool[steam.Height];
        for (int y = 0; y < steam.Height; y++)
        {
            int count = 0;
            for (int x = 0; x < steam.Width; x++) if (strong[y * steam.Width + x]) count++;
            if (count < Math.Max(10, steam.Width / 3)) continue;
            for (int row = Math.Max(0, y - 1); row <= Math.Min(steam.Height - 1, y + 1); row++)
            {
                structuralRows[row] = true;
                fixedTop = Math.Min(fixedTop, row); fixedBottom = Math.Max(fixedBottom, row);
            }
        }
        for (int y = 0; y < steam.Height; y++)
            if (structuralRows[y])
                for (int x = 0; x < steam.Width; x++) candidates[y * steam.Width + x] = strong[y * steam.Width + x] = false;
        for (int y = 0; y < steam.Height; y++)
        {
            for (int x = 0; x < steam.Width; x++)
            {
                int item = y * steam.Width + x;
                if (!candidates[item] || strong[item]) continue;
                bool nearInk = false;
                for (int dy = -3; dy <= 3 && !nearInk; dy++)
                    for (int dx = -3; dx <= 3; dx++)
                    {
                        int nx = x + dx, ny = y + dy;
                        if (nx >= 0 && nx < steam.Width && ny >= 0 && ny < steam.Height
                            && strong[ny * steam.Width + nx]) { nearInk = true; break; }
                    }
                if (!nearInk) candidates[item] = false;
            }
        }
        var visited = new bool[candidates.Length];
        var queue = new int[candidates.Length];
        int steamCount = 0;
        double reconstructionError = 0;
        for (int start = 0; start < candidates.Length; start++)
        {
            if (!candidates[start] || visited[start]) continue;
            int head = 0, tail = 1;
            queue[0] = start;
            visited[start] = true;
            while (head < tail)
            {
                int current = queue[head++], cx = current % steam.Width, cy = current / steam.Width;
                for (int dy = -1; dy <= 1; dy++)
                {
                    for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = cx + dx, ny = cy + dy;
                        if (nx < 0 || nx >= steam.Width || ny < 0 || ny >= steam.Height) continue;
                        int next = ny * steam.Width + nx;
                        if (!candidates[next] || visited[next]) continue;
                        visited[next] = true;
                        queue[tail++] = next;
                    }
                }
            }
            if (tail < 4) continue;
            for (int index = 0; index < tail; index++)
            {
                int item = queue[index], x = item % steam.Width, y = item / steam.Width;
                int p = ((steam.Y + y) * Width + steam.X + x) * 4;
                ExtractPixel(original, clean, p, steamPixels, item * 4);
                for (int c = 0; c < 3; c++)
                {
                    background[p + c] = clean[p + c];
                    double alpha = steamPixels[item * 4 + 3] / 255.0;
                    reconstructionError += Math.Abs(Math.Round(steamPixels[item * 4 + c] * alpha
                        + clean[p + c] * (1 - alpha)) - original[p + c]);
                }
                steamCount++;
            }
        }
        if (steamCount < 15) throw new InvalidOperationException("The painted steam could not be separated reliably.");
        var ferryPixels = new byte[ferry.Width * ferry.Height * 4];
        using (var silhouette = new GraphicsPath())
        {
            var points = new Point[boatPolygon.Length / 2];
            for (int index = 0; index < points.Length; index++) points[index] = new Point(boatPolygon[index * 2], boatPolygon[index * 2 + 1]);
            silhouette.AddPolygon(points);
            for (int y = 0; y < ferry.Height; y++)
            {
                for (int x = 0; x < ferry.Width; x++)
                {
                    int sx = ferry.X + x, sy = ferry.Y + y;
                    int p = (sy * Width + sx) * 4, target = (y * ferry.Width + x) * 4;
                    if (silhouette.IsVisible(sx + 0.5f, sy + 0.5f))
                    {
                        for (int c = 0; c < 3; c++) ferryPixels[target + c] = original[p + c];
                        ferryPixels[target + 3] = 255;
                    }
                    else if (sy > 276 && original[p + 2] > clean[p + 2] + 12
                        && original[p + 1] > clean[p + 1] + 3 && original[p + 2] > original[p + 1]
                        && original[p + 1] > original[p] * 1.02)
                        ExtractPixel(original, clean, p, ferryPixels, target);
                }
            }
        }
        Save(System.IO.Path.Combine(output, "scene-base.png"), background, Width, Height);
        Save(System.IO.Path.Combine(output, "steam.png"), steamPixels, steam.Width, steam.Height);
        Save(System.IO.Path.Combine(output, "ferry.png"), ferryPixels, ferry.Width, ferry.Height);
        return new[] { (double)steamCount, reconstructionError / (steamCount * 3), (double)fixedTop, (double)fixedBottom };
    }

    public static void SourceLayer(string path, string destination, int[] rectangle, bool elliptical)
    {
        var region = Rect(rectangle);
        byte[] source;
        using (var image = Load(path)) source = Read(image);
        var pixels = new byte[region.Width * region.Height * 4];
        for (int y = 0; y < region.Height; y++)
        {
            for (int x = 0; x < region.Width; x++)
            {
                double alpha;
                if (elliptical)
                {
                    double nx = (x + 0.5 - region.Width / 2.0) / (region.Width / 2.0);
                    double ny = (y + 0.5 - region.Height / 2.0) / (region.Height / 2.0);
                    double radius = Math.Sqrt(nx * nx + ny * ny);
                    alpha = Math.Clamp((1 - radius) / 0.45, 0, 1);
                }
                else
                {
                    double edge = Math.Min(Math.Min(x, region.Width - 1 - x), Math.Min(y, region.Height - 1 - y));
                    alpha = Math.Clamp(edge / 12.0, 0, 1);
                }
                int from = ((region.Y + y) * Width + region.X + x) * 4;
                int to = (y * region.Width + x) * 4;
                for (int c = 0; c < 3; c++) pixels[to + c] = source[from + c];
                pixels[to + 3] = (byte)Math.Round(alpha * 255);
            }
        }
        Save(destination, pixels, region.Width, region.Height);
    }

    public static string GlassMask(string masterPath, string destination, int[] rectangle)
    {
        var crop = Rect(rectangle);
        byte[] master;
        using (var image = Load(masterPath)) master = Read(image);
        byte[] full;
        using (var image = new Bitmap(Width, Height, PixelFormat.Format32bppArgb))
        using (var glass = new Region())
        {
            glass.MakeEmpty();
            var panes = new[] { new Rectangle(311,17,192,353), new Rectangle(519,17,481,353), new Rectangle(1018,17,230,353) };
            foreach (var pane in panes) glass.Union(pane);
            var ellipses = new[] {
                new Rectangle(332,37,96,62), new Rectangle(1134,36,96,62),
                new Rectangle(244,254,150,51), new Rectangle(252,228,133,51),
                new Rectangle(334,313,128,64), new Rectangle(325,359,146,49)
            };
            foreach (var ellipse in ellipses)
                using (var shape = new GraphicsPath()) { shape.AddEllipse(ellipse); glass.Exclude(shape); }
            glass.Exclude(new Rectangle(378,17,4,36));
            glass.Exclude(new Rectangle(1180,17,4,36));
            glass.Exclude(new Rectangle(307,292,26,80));
            using (var sofa = new GraphicsPath())
            {
                sofa.AddPolygon(new[] {
                    new Point(873,370), new Point(877,345), new Point(884,334), new Point(900,331),
                    new Point(1248,332), new Point(1248,370)
                });
                glass.Exclude(sofa);
            }
            using (var graphics = Graphics.FromImage(image))
            {
                graphics.SmoothingMode = SmoothingMode.None;
                graphics.FillRegion(Brushes.White, glass);
            }
            full = Read(image);
        }
        foreach (var plant in new[] { new Rectangle(418,275,80,95), new Rectangle(1150,80,130,290) })
        {
            for (int y = plant.Top; y < plant.Bottom; y++)
                for (int x = plant.Left; x < plant.Right; x++)
                {
                    int p = (y * Width + x) * 4;
                    int b = master[p], g = master[p + 1], r = master[p + 2];
                    if (r > b * 0.9 && g > b * 0.85 && r + g + b < 435)
                        full[p] = full[p + 1] = full[p + 2] = full[p + 3] = 0;
                }
        }
        // Rails, posts, sills and planters crossing the water must occlude the ferry and its reflection.
        var wood = new bool[Width * Height];
        for (int y = 244; y < 372; y++)
            for (int x = 311; x < 1248; x++)
            {
                int p = (y * Width + x) * 4;
                int b = master[p], g = master[p + 1], r = master[p + 2];
                double luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
                wood[y * Width + x] = luma < 60 && g <= r + 2 && b <= r + 8;
            }
        var frameMembers = new bool[Width * Height];
        var report = new StringBuilder();
        var seen = new bool[Width * Height];
        var queue = new int[Width * Height];
        for (int start = 0; start < wood.Length; start++)
        {
            if (!wood[start] || seen[start]) continue;
            int head = 0, tail = 1, left = Width, right = 0, top = Height, bottom = 0;
            queue[0] = start; seen[start] = true;
            while (head < tail)
            {
                int current = queue[head++], cx = current % Width, cy = current / Width;
                left = Math.Min(left, cx); right = Math.Max(right, cx); top = Math.Min(top, cy); bottom = Math.Max(bottom, cy);
                int[] next = { current - 1, current + 1, current - Width, current + Width };
                foreach (int item in next)
                {
                    if (item < 0 || item >= wood.Length || seen[item] || !wood[item]) continue;
                    if (Math.Abs(item % Width - cx) > 1) continue;
                    seen[item] = true; queue[tail++] = item;
                }
            }
            int width = right - left + 1, height = bottom - top + 1;
            bool touchesFrame = left <= 313 || right >= 1246 || bottom >= 366
                || (left <= 521 && right >= 501) || (left <= 1020 && right >= 998);
            bool member = tail >= 30 && (touchesFrame || tail >= 400);
            if (!member) continue;
            if (width >= 14 || height >= 8)
                report.Append(left).Append(',').Append(top).Append(' ').Append(width).Append('x').Append(height).Append(" n=").Append(tail).Append("; ");
            for (int index = 0; index < tail; index++) frameMembers[queue[index]] = true;
        }
        for (int y = 244; y < 372; y++)
            for (int x = 311; x < 1248; x++)
            {
                if (!frameMembers[y * Width + x]) continue;
                for (int dy = -1; dy <= 1; dy++)
                    for (int dx = -1; dx <= 1; dx++)
                    {
                        int p = ((y + dy) * Width + x + dx) * 4;
                        full[p] = full[p + 1] = full[p + 2] = full[p + 3] = 0;
                    }
            }
        GlassReport = report.ToString();
        GlassAlpha = new byte[Width * Height];
        for (int index = 0; index < GlassAlpha.Length; index++) GlassAlpha[index] = full[index * 4 + 3];
        var pixels = new byte[crop.Width * crop.Height * 4];
        for (int y = 0; y < crop.Height; y++)
            Array.Copy(full, ((crop.Y + y) * Width + crop.X) * 4, pixels, y * crop.Width * 4, crop.Width * 4);
        Save(destination, pixels, crop.Width, crop.Height);
        uint seed = 75219;
        var json = new StringBuilder("[");
        var windows = new[] { new Rectangle(311,17,192,353), new Rectangle(519,17,481,353), new Rectangle(1018,17,230,353) };
        for (int index = 0; index < 68; index++)
        {
            var pane = windows[index % windows.Length];
            bool found = false;
            for (int attempt = 0; attempt < 2000; attempt++)
            {
                seed = unchecked(seed * 1664525u + 1013904223u);
                int x = pane.X + 6 + (int)(seed % (uint)(pane.Width - 12));
                seed = unchecked(seed * 1664525u + 1013904223u);
                int y = pane.Y + 8 + (int)(seed % (uint)(pane.Height - 18));
                if (full[(y * Width + x) * 4 + 3] < 250) continue;
                if (index > 0) json.Append(',');
                json.Append('[').Append(x).Append(',').Append(y).Append(']');
                found = true; break;
            }
            if (!found) throw new InvalidOperationException("No valid glass position for rain impact.");
        }
        return json.Append(']').ToString();
    }

    public static string GlassReport = "";
    public static byte[] GlassAlpha;

    private static double Luma(byte[] pixels, int p)
    {
        return pixels[p + 2] * 0.2126 + pixels[p + 1] * 0.7152 + pixels[p] * 0.0722;
    }

    private static int MaxDifference(byte[] a, byte[] b, int p)
    {
        return Math.Max(Math.Abs(a[p] - b[p]), Math.Max(Math.Abs(a[p + 1] - b[p + 1]), Math.Abs(a[p + 2] - b[p + 2])));
    }

    private static bool[] Dilate(bool[] mask, int w, int h, int radius)
    {
        var result = (bool[])mask.Clone();
        if (radius <= 0) return result;
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                if (!mask[y * w + x]) continue;
                for (int dy = -radius; dy <= radius; dy++)
                    for (int dx = -radius; dx <= radius; dx++)
                    {
                        if (dx * dx + dy * dy > radius * radius + radius) continue;
                        int nx = x + dx, ny = y + dy;
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h) result[ny * w + nx] = true;
                    }
            }
        return result;
    }

    private static bool[] Erode(bool[] mask, int w, int h, int radius)
    {
        var inverse = new bool[mask.Length];
        for (int index = 0; index < mask.Length; index++) inverse[index] = !mask[index];
        var grown = Dilate(inverse, w, h, radius);
        var result = new bool[mask.Length];
        for (int index = 0; index < mask.Length; index++) result[index] = !grown[index];
        return result;
    }

    private static bool[] FillHoles(bool[] mask, int w, int h)
    {
        var outside = new bool[mask.Length];
        var queue = new int[mask.Length];
        int head = 0, tail = 0;
        for (int index = 0; index < mask.Length; index++)
        {
            int x = index % w, y = index / w;
            if ((x == 0 || y == 0 || x == w - 1 || y == h - 1) && !mask[index]) { outside[index] = true; queue[tail++] = index; }
        }
        while (head < tail)
        {
            int current = queue[head++], cx = current % w, cy = current / w;
            if (cx > 0 && !mask[current - 1] && !outside[current - 1]) { outside[current - 1] = true; queue[tail++] = current - 1; }
            if (cx < w - 1 && !mask[current + 1] && !outside[current + 1]) { outside[current + 1] = true; queue[tail++] = current + 1; }
            if (cy > 0 && !mask[current - w] && !outside[current - w]) { outside[current - w] = true; queue[tail++] = current - w; }
            if (cy < h - 1 && !mask[current + w] && !outside[current + w]) { outside[current + w] = true; queue[tail++] = current + w; }
        }
        var result = new bool[mask.Length];
        for (int index = 0; index < mask.Length; index++) result[index] = !outside[index];
        return result;
    }

    private static int[][] Components(bool[] mask, int w, int h)
    {
        var result = new int[16][];
        int count = 0;
        var seen = new bool[mask.Length];
        var queue = new int[mask.Length];
        for (int start = 0; start < mask.Length; start++)
        {
            if (!mask[start] || seen[start]) continue;
            int head = 0, tail = 1;
            queue[0] = start; seen[start] = true;
            while (head < tail)
            {
                int current = queue[head++], cx = current % w, cy = current / w;
                for (int dy = -1; dy <= 1; dy++)
                    for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = cx + dx, ny = cy + dy;
                        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                        int next = ny * w + nx;
                        if (!mask[next] || seen[next]) continue;
                        seen[next] = true; queue[tail++] = next;
                    }
            }
            var component = new int[tail];
            Array.Copy(queue, component, tail);
            if (count == result.Length) Array.Resize(ref result, count * 2);
            result[count++] = component;
        }
        Array.Resize(ref result, count);
        return result;
    }

    private static bool[] AnimalMask(byte[] frame, byte[] clean, Rectangle region, bool loose)
    {
        int w = region.Width, h = region.Height;
        var core = new bool[w * h];
        var weak = new int[w * h];
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                int p = ((region.Y + y) * Width + region.X + x) * 4;
                weak[y * w + x] = MaxDifference(frame, clean, p);
                core[y * w + x] = weak[y * w + x] > 30;
            }
        var components = Components(core, w, h);
        int[] largest = null;
        foreach (var component in components) if (largest == null || component.Length > largest.Length) largest = component;
        if (largest == null || largest.Length < 200) throw new InvalidOperationException("No animal was found in a matte region.");
        var body = new bool[w * h];
        foreach (int index in largest) body[index] = true;
        body = FillHoles(Erode(Dilate(body, w, h, 2), w, h, 2), w, h);
        for (int pass = 0; pass < 2; pass++)
        {
            var grown = Dilate(body, w, h, 1);
            for (int index = 0; index < body.Length; index++) if (grown[index] && weak[index] > 14) body[index] = true;
        }
        if (!loose) return body;
        var near = Dilate(body, w, h, 10);
        var result = (bool[])body.Clone();
        foreach (var component in components)
        {
            if (component.Length < 3 || component == largest) continue;
            bool close = false;
            foreach (int index in component) if (near[index]) { close = true; break; }
            if (close) foreach (int index in component) result[index] = true;
        }
        var shadowZone = Dilate(body, w, h, 6);
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                int index = y * w + x;
                if (!shadowZone[index] || result[index]) continue;
                int p = ((region.Y + y) * Width + region.X + x) * 4;
                if (Luma(frame, p) < Luma(clean, p) - 10) result[index] = true;
            }
        return FillHoles(result, w, h);
    }

    public static string MattedAtlas(string[] paths, string cleanPath, string destination, int[] rectangle)
    {
        var region = Rect(rectangle);
        int w = region.Width, h = region.Height;
        byte[] clean;
        using (var image = Load(cleanPath)) clean = Read(image);
        var frames = new byte[paths.Length][];
        for (int frame = 0; frame < paths.Length; frame++)
            using (var image = Load(paths[frame])) frames[frame] = Read(image);
        var body = AnimalMask(frames[0], clean, region, false);
        var masterLoose = Dilate(AnimalMask(frames[0], clean, region, true), w, h, 2);
        int atlasWidth = w * paths.Length;
        var atlas = new byte[atlasWidth * h * 4];
        var stats = new StringBuilder("{\"coverage\":[");
        var border = new StringBuilder("],\"border\":[");
        var ring = new StringBuilder("],\"ring\":[");
        int top = h, bottom = -1;
        for (int index = 0; index < body.Length; index++)
            if (body[index]) { top = Math.Min(top, index / w); bottom = Math.Max(bottom, index / w); }
        for (int frame = 0; frame < paths.Length; frame++)
        {
            var alpha = frame == 0 ? body : Dilate(AnimalMask(frames[frame], clean, region, true), w, h, 1);
            if (frame > 0) for (int index = 0; index < alpha.Length; index++) alpha[index] |= masterLoose[index];
            int covered = 0, edge = 0;
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    int index = y * w + x;
                    if (!alpha[index]) continue;
                    covered++;
                    if (x == 0 || y == 0 || x == w - 1 || y == h - 1) edge++;
                    int source = ((region.Y + y) * Width + region.X + x) * 4;
                    int target = (y * atlasWidth + frame * w + x) * 4;
                    atlas[target] = frames[frame][source];
                    atlas[target + 1] = frames[frame][source + 1];
                    atlas[target + 2] = frames[frame][source + 2];
                    atlas[target + 3] = 255;
                }
            double ringError = 0;
            int ringCount = 0;
            if (frame > 0)
            {
                var outer = Dilate(alpha, w, h, 3);
                for (int index = 0; index < alpha.Length; index++)
                {
                    if (!outer[index] || alpha[index]) continue;
                    int source = ((region.Y + index / w) * Width + region.X + index % w) * 4;
                    for (int c = 0; c < 3; c++) ringError += Math.Abs(frames[frame][source + c] - frames[0][source + c]);
                    ringCount += 3;
                }
            }
            string separator = frame > 0 ? "," : "";
            stats.Append(separator).Append(Math.Round(covered / (double)(w * h), 3));
            border.Append(separator).Append(edge);
            ring.Append(separator).Append(ringCount == 0 ? 0 : Math.Round(ringError / ringCount, 2));
        }
        Save(destination, atlas, atlasWidth, h);
        return stats.Append(border).Append(ring).Append("],\"body\":[").Append(top).Append(',').Append(bottom).Append("]}").ToString();
    }

    public static string LightBlobs(string masterPath, int[] excludedRectangle)
    {
        if (GlassAlpha == null) throw new InvalidOperationException("Build the glass mask before extracting lights.");
        byte[] master;
        using (var image = Load(masterPath)) master = Read(image);
        var excluded = Rect(excludedRectangle);
        var lit = new bool[Width * Height];
        var ripple = new bool[Width * Height];
        var beacon = new bool[Width * Height];
        for (int y = 90; y < 370; y++)
            for (int x = 311; x < 1248; x++)
            {
                int index = y * Width + x, p = index * 4;
                if (GlassAlpha[index] < 250 || excluded.Contains(x, y)) continue;
                int b = master[p], g = master[p + 1], r = master[p + 2];
                double luma = Luma(master, p);
                bool water = y >= 252;
                // Red aviation warning lights sit on the tower tops above the waterfront.
                bool red = y < 225 && r >= 130 && g < r * 0.48 && b < r * 0.55;
                bool warm = water ? luma >= 55 && r >= b + 25 : luma >= 70 && r >= b + 30 && g >= b + 5;
                if (!warm && !red) continue;
                lit[index] = true;
                ripple[index] = water;
                beacon[index] = red;
            }
        var json = new StringBuilder("[");
        var seen = new bool[lit.Length];
        var queue = new int[lit.Length];
        int blobs = 0, pixels = 0;
        for (int start = 0; start < lit.Length; start++)
        {
            if (!lit[start] || seen[start]) continue;
            int head = 0, tail = 1;
            queue[0] = start; seen[start] = true;
            while (head < tail)
            {
                int current = queue[head++];
                int[] next = { current - 1, current + 1, current - Width, current + Width };
                foreach (int item in next)
                {
                    if (item < 0 || item >= lit.Length || seen[item] || !lit[item]) continue;
                    if (Math.Abs(item % Width - current % Width) > 1 || ripple[item] != ripple[start] || beacon[item] != beacon[start]) continue;
                    seen[item] = true; queue[tail++] = item;
                }
            }
            double offR = 0, offG = 0, offB = 0;
            int offCount = 0;
            for (int index = 0; index < tail; index++)
            {
                int cx = queue[index] % Width, cy = queue[index] / Width;
                for (int dy = -2; dy <= 2; dy++)
                    for (int dx = -2; dx <= 2; dx++)
                    {
                        int nx = cx + dx, ny = cy + dy, neighbor = ny * Width + nx;
                        if (nx < 0 || ny < 0 || nx >= Width || ny >= Height || lit[neighbor]) continue;
                        int p = neighbor * 4;
                        offB += master[p]; offG += master[p + 1]; offR += master[p + 2]; offCount++;
                    }
            }
            if (offCount == 0) continue;
            string kind = beacon[start] ? "b" : ripple[start] ? "r" : tail > 60 ? "l" : "w";
            if (blobs++ > 0) json.Append(',');
            json.Append("{\"k\":\"").Append(kind).Append("\",\"o\":[")
                .Append((int)Math.Round(offR / offCount)).Append(',')
                .Append((int)Math.Round(offG / offCount)).Append(',')
                .Append((int)Math.Round(offB / offCount)).Append("],\"p\":[");
            for (int index = 0; index < tail; index++)
            {
                if (index > 0) json.Append(',');
                json.Append(queue[index] % Width).Append(',').Append(queue[index] / Width);
            }
            json.Append("]}");
            pixels += tail;
        }
        LightReport = blobs + " blobs, " + pixels + " pixels";
        return json.Append(']').ToString();
    }

    public static string LightReport = "";
}
'@

$source = Join-Path $ProjectRoot 'art-source\v04-unified'
$output = Join-Path $ProjectRoot 'public\assets\v06'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$paths = @('01-master.png','02-wake.png','03-stand.png','04-shake-bark.png','05-shake-return.png') |
    ForEach-Object { Join-Path $source $_ }
$petsRemoved = Join-Path $source '07-pets-removed.png'
function Convert-Rect([int[]]$Values) {
    return [int[]]@(
        [Math]::Round($Values[0] * 1280 / 1672)
        [Math]::Round($Values[1] * 720 / 941)
        [Math]::Round($Values[2] * 1280 / 1672)
        [Math]::Round($Values[3] * 720 / 941)
    )
}
function Rect-Object([int[]]$Values) {
    return @{ x=$Values[0]; y=$Values[1]; width=$Values[2]; height=$Values[3] }
}

# Every actor tile carries a per-pixel animal matte derived from the pets-free plate,
# so breathing and pose changes never move rug, perch or sofa pixels.
$definitions = @(
    @{ id='ginger'; native=@(318,286,198,93); frames=@(0); map=@(0); breathes=$true },
    @{ id='longhair'; native=@(422,390,195,116); frames=@(0); map=@(0); breathes=$true },
    @{ id='labradoodle'; native=@(1262,646,390,226); frames=@(0); map=@(0); breathes=$true },
    @{ id='shiba'; native=@(990,560,300,290); frames=@(0,1,2,3,4); map=@(0,1,1,2,3,4); breathes=$true },
    @{ id='yorkie'; native=@(1330,385,280,200); frames=@(0,1,2,3); map=@(0,1,2,3); breathes=$true }
)
$actors = @()
$bytes = 0
foreach ($definition in $definitions) {
    $rect = Convert-Rect $definition.native
    $framePaths = [string[]]@($definition.frames | ForEach-Object { $paths[$_] })
    $name = "$($definition.id).png"
    $stats = [UnifiedSceneBuilder]::MattedAtlas($framePaths, $petsRemoved, (Join-Path $output $name), $rect) | ConvertFrom-Json
    $bytes += $rect[2] * $rect[3] * $framePaths.Length * 4
    $actors += [ordered]@{
        id=$definition.id; image=$name; region=(Rect-Object $rect)
        frames=$framePaths.Length; frameMap=$definition.map
        breathes=$definition.breathes; body=$stats.body
        coverage=$stats.coverage; borderPixels=$stats.border; revealSeam=$stats.ring
    }
}
$steam = Convert-Rect @(880,455,50,91)
$ferry = Convert-Rect @(991,322,154,103)
$nativePolygon = @(1003,350,1015,346,1019,338,1040,338,1041,332,1054,332,1056,326,1063,326,1065,335,1094,334,1097,330,1105,330,1106,336,1124,337,1126,344,1137,348,1130,357,1013,360)
$polygon = for ($index=0; $index -lt $nativePolygon.Length; $index++) {
    if ($index % 2 -eq 0) { [int][Math]::Round($nativePolygon[$index] * 1280 / 1672) }
    else { [int][Math]::Round($nativePolygon[$index] * 720 / 941) }
}
$quality = [UnifiedSceneBuilder]::BaseAndEffects(
    $paths[0], (Join-Path $source '06-clean-water-steam.png'), $output,
    $steam, $ferry, [int[]]$polygon)
$glass = [int[]]@(311,17,937,353)
$rainImpacts = [UnifiedSceneBuilder]::GlassMask(
    $paths[0], (Join-Path $output 'glass-mask.png'), $glass) | ConvertFrom-Json
$moonSky = [int[]]@(790,10,200,146)
$moonWater = [int[]]@(820,244,142,91)
[UnifiedSceneBuilder]::SourceLayer($paths[0], (Join-Path $output 'moon-sky.png'), $moonSky, $true)
[UnifiedSceneBuilder]::SourceLayer((Join-Path $output 'scene-base.png'),
    (Join-Path $output 'moon-water.png'), $moonWater, $false)
$lightJson = [UnifiedSceneBuilder]::LightBlobs((Join-Path $output 'scene-base.png'), $moonWater)
[System.IO.File]::WriteAllText((Join-Path $output 'city-lights.json'), $lightJson, [System.Text.UTF8Encoding]::new($false))
$manifest = [ordered]@{
    version='v06-polish'; width=1280; height=720; source='single-complete-painting'
    actors=$actors
    steam=@{ image='steam.png'; region=(Rect-Object $steam); pixels=[int]$quality[0]; reconstructionError=[Math]::Round($quality[1],3); fixedBand=@([int]$quality[2],[int]$quality[3]); rise=26; period=4.2 }
    ferry=@{ image='ferry.png'; region=(Rect-Object $ferry); speed=9; minX=(311-$ferry[2]-8); maxX=1256; verticalOffset=39 }
    glass=@{ image='glass-mask.png'; region=(Rect-Object $glass); impacts=$rainImpacts; frameMembers=[UnifiedSceneBuilder]::GlassReport }
    moon=@{
        center=@(884,75); coreRadius=20
        sky=@{ image='moon-sky.png'; region=(Rect-Object $moonSky) }
        water=@{ image='moon-water.png'; region=(Rect-Object $moonWater) }
    }
    lights=@{ file='city-lights.json'; fps=12; summary=[UnifiedSceneBuilder]::LightReport }
    windows=@(@(311,17,192,353),@(519,17,481,353),@(1018,17,230,353))
    textureBytes=$bytes + $steam[2]*$steam[3]*4 + $ferry[2]*$ferry[3]*4 + $glass[2]*$glass[3]*4 + $moonSky[2]*$moonSky[3]*4 + $moonWater[2]*$moonWater[3]*4
}
[System.IO.File]::WriteAllText((Join-Path $output 'scene.json'),
    ($manifest | ConvertTo-Json -Depth 12), [System.Text.UTF8Encoding]::new($false))
$manifest.actors | ForEach-Object {
    [pscustomobject]@{ Actor=$_.id; Region=($_.region | ConvertTo-Json -Compress); Coverage=($_.coverage -join '/'); Border=($_.borderPixels -join '/'); RevealSeam=($_.revealSeam -join '/'); Body=($_.body -join '-') }
} | Format-Table -AutoSize | Out-String -Width 200
Write-Output "Glass frame members removed: $([UnifiedSceneBuilder]::GlassReport)"
Write-Output "City lights: $([UnifiedSceneBuilder]::LightReport)"
Write-Output "Painted steam pixels: $([int]$quality[0]); reconstruction error: $([Math]::Round($quality[1],3)) RGB."
Write-Output "Animation textures: $([Math]::Round($manifest.textureBytes / 1MB,2)) MiB."