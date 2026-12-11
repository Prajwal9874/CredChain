using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

internal static class Launcher {
    static bool Ready(string origin) {
        try {
            var request = (HttpWebRequest)WebRequest.Create(origin + "/api/config");
            request.Timeout = 900;
            request.Proxy = null;
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream())) {
                return reader.ReadToEnd().Contains("\"abis\"") && IsManifest(origin);
            }
        } catch (WebException) { return false; }
    }
    static bool IsManifest(string origin) {
        var request = (HttpWebRequest)WebRequest.Create(origin + "/manifest.webmanifest");
        request.Timeout = 900;
        request.Proxy = null;
        using (var response = request.GetResponse())
        using (var reader = new StreamReader(response.GetResponseStream())) {
            return reader.ReadToEnd().Contains("CredChain Registry");
        }
    }
    [STAThread]
    static void Main() {
        try {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string origin = "https://credchain-dfg0.onrender.com";
            string env = Path.Combine(root, ".env");
            if (File.Exists(env)) {
                foreach (string line in File.ReadAllLines(env))
                    if (line.StartsWith("APP_ORIGIN=")) origin = line.Substring(11).Trim().TrimEnd('/');
            }
            Uri uri;
            if (!Uri.TryCreate(origin, UriKind.Absolute, out uri) ||
                !(uri.Scheme == "https" || (uri.Scheme == "http" && uri.IsLoopback)))
                throw new Exception("Check APP_ORIGIN in the project configuration.");
            using (var mutex = new Mutex(false, "Local\\CredChainLaunch")) {
                if (!mutex.WaitOne(45000)) throw new Exception("Another CredChain launch is in progress.");
                try {
                    if (!Ready(origin)) {
                        if (!uri.IsLoopback) throw new Exception("The configured registry is unreachable.");
                        var info = new ProcessStartInfo("node.exe", "--env-file-if-exists=.env server.mjs");
                        info.WorkingDirectory = root;
                        info.UseShellExecute = false;
                        info.CreateNoWindow = true;
                        using (var server = Process.Start(info)) {
                            bool ready = false;
                            for (int i = 0; i < 60 && !server.HasExited; i++) {
                                Thread.Sleep(500);
                                if (Ready(origin)) { ready = true; break; }
                            }
                            if (!ready) throw new Exception("Could not start the registry. Open Start CredChain.cmd to view the server output.");
                        }
                    }
                } finally { mutex.ReleaseMutex(); }
            }
            string[] roots = {Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)};
            foreach (string folder in roots)
                foreach (string relative in new[]{"Microsoft\\Edge\\Application\\msedge.exe","Google\\Chrome\\Application\\chrome.exe"}) {
                    string browser = Path.Combine(folder, relative);
                    if (File.Exists(browser)) {
                        Process.Start(browser, "--app=\"" + uri.AbsoluteUri.TrimEnd('/') + "/#verify\"");
                        return;
                    }
                }
            throw new Exception("Install Edge or Chrome to open the desktop window, or use the website in your browser.");
        } catch (Exception ex) { MessageBox.Show(ex.Message, "CredChain", MessageBoxButtons.OK, MessageBoxIcon.Information); }
    }
}

