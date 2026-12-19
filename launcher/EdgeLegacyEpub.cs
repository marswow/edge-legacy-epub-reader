using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace EdgeLegacyEpubLauncher
{
    internal static class Program
    {
        private const int DefaultPort = 18420;

        [STAThread]
        private static int Main(string[] args)
        {
            string epubPath = null;
            int port = DefaultPort;

            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (a == "--port" && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[++i], out parsed) && parsed > 0 && parsed < 65536)
                    {
                        port = parsed;
                    }
                }
                else if (!a.StartsWith("--"))
                {
                    epubPath = a;
                }
            }

            if (!string.IsNullOrEmpty(epubPath))
            {
                try { epubPath = Path.GetFullPath(epubPath); } catch { }
            }

            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string rootDir = Path.GetFullPath(Path.Combine(exeDir, ".."));
            string serverScript = Path.Combine(rootDir, "server", "index.js");
            string baseUrl = "http://127.0.0.1:" + port;

            // 1. Reuse already-running server instance cleanly (no console flash, no EADDRINUSE)
            if (IsServerHealthy(baseUrl))
            {
                string targetUrl = baseUrl;
                if (!string.IsNullOrEmpty(epubPath) && File.Exists(epubPath))
                {
                    string bookId = OpenLocalOnServer(baseUrl, epubPath);
                    if (!string.IsNullOrEmpty(bookId))
                    {
                        targetUrl = baseUrl + "/?book=" + Uri.EscapeDataString(bookId);
                    }
                }
                LaunchAppWindow(targetUrl);
                return 0;
            }

            // 2. Start local Node.js server silently with no black console window
            if (!File.Exists(serverScript))
            {
                MessageBox.Show(
                    "找不到 server\\index.js：\n" + serverScript,
                    "Edge Legacy EPUB Reader",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            string nodeExe = FindNodeExe();
            if (string.IsNullOrEmpty(nodeExe))
            {
                MessageBox.Show(
                    "未检测到 Node.js（需要 >= 18.0.0）。\n请先安装 Node.js 后再双击打开 .epub 文件。",
                    "Edge Legacy EPUB Reader",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            StringBuilder cmdArgs = new StringBuilder();
            cmdArgs.Append(Quote(serverScript));
            cmdArgs.Append(" --port ").Append(port);
            cmdArgs.Append(" --open-app");
            if (!string.IsNullOrEmpty(epubPath) && File.Exists(epubPath))
            {
                cmdArgs.Append(' ').Append(Quote(epubPath));
            }

            ProcessStartInfo psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = cmdArgs.ToString(),
                WorkingDirectory = rootDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            };

            try
            {
                Process.Start(psi);
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "启动阅读器失败：\n" + ex.Message,
                    "Edge Legacy EPUB Reader",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }
        }

        private static bool IsServerHealthy(string baseUrl)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/health");
                req.Method = "GET";
                req.Timeout = 700;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    string body = sr.ReadToEnd();
                    return resp.StatusCode == HttpStatusCode.OK && body.Contains("edge-legacy-epub-reader");
                }
            }
            catch
            {
                return false;
            }
        }

        private static string OpenLocalOnServer(string baseUrl, string filePath)
        {
            try
            {
                string escaped = filePath.Replace("\\", "\\\\").Replace("\"", "\\\"");
                string json = "{\"filePath\":\"" + escaped + "\"}";
                byte[] bytes = Encoding.UTF8.GetBytes(json);

                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(baseUrl + "/api/books/open-local");
                req.Method = "POST";
                req.ContentType = "application/json; charset=utf-8";
                req.ContentLength = bytes.Length;
                req.Timeout = 15000;
                using (Stream s = req.GetRequestStream())
                {
                    s.Write(bytes, 0, bytes.Length);
                }
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
                {
                    string body = sr.ReadToEnd();
                    Match m = Regex.Match(body, "\"id\"\\s*:\\s*\"([a-fA-F0-9]+)\"");
                    if (m.Success) return m.Groups[1].Value;
                }
            }
            catch { }
            return null;
        }

        private static string FindNodeExe()
        {
            string[] candidates =
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe"),
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string part in pathEnv.Split(';'))
            {
                string dir = part.Trim().Trim('"');
                if (string.IsNullOrEmpty(dir)) continue;
                string candidate = Path.Combine(dir, "node.exe");
                if (File.Exists(candidate)) return candidate;
            }
            return null;
        }

        private static void LaunchAppWindow(string url)
        {
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? "C:\\Program Files (x86)";
            string pf = Environment.GetEnvironmentVariable("ProgramFiles") ?? "C:\\Program Files";
            string[] browsers =
            {
                Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe"),
            };
            foreach (string exe in browsers)
            {
                if (File.Exists(exe))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = exe,
                        Arguments = "--app=" + Quote(url) + " --window-size=1280,860",
                        UseShellExecute = false
                    });
                    return;
                }
            }
            Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
        }

        private static string Quote(string s)
        {
            return "\"" + s.Replace("\"", "\\\"") + "\"";
        }
    }
}
