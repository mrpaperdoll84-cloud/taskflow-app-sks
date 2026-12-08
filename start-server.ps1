param(
  [int]$Port = 8787
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://127.0.0.1:$Port/")
$Listener.Start()

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".ico"  = "image/x-icon"
}

Write-Host "TaskFlow server running at http://127.0.0.1:$Port/"
Write-Host "Press Ctrl+C to stop."

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $ReqPath = $Context.Request.Url.LocalPath
    if ($ReqPath -eq "/") { $ReqPath = "/index.html" }

    $RelPath = $ReqPath.TrimStart("/").Replace("/", "\")
    $FilePath = Join-Path $Root $RelPath
    $FullPath = [System.IO.Path]::GetFullPath($FilePath)

    if (-not $FullPath.StartsWith($Root) -or -not (Test-Path $FullPath -PathType Leaf)) {
      $Context.Response.StatusCode = 404
      $Bytes = [System.Text.Encoding]::UTF8.GetBytes("Not Found")
      $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
      $Context.Response.Close()
      continue
    }

    $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
    $ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
    $FileBytes = [System.IO.File]::ReadAllBytes($FullPath)

    $Context.Response.StatusCode = 200
    $Context.Response.ContentType = $ContentType
    $Context.Response.ContentLength64 = $FileBytes.Length
    $Context.Response.OutputStream.Write($FileBytes, 0, $FileBytes.Length)
    $Context.Response.Close()
  }
} finally {
  $Listener.Stop()
  $Listener.Close()
}
