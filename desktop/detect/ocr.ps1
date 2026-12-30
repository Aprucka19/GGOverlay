# The Windows counterpart of ocr.swift, using the text recogniser built into Windows 10 and 11.
# Reads pictures from stdin (4 bytes of length, big-endian, then a PNG) and writes one line of JSON
# for each: the words found and where they are. Nothing is saved.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(-1); $t.Result }

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$in = [Console]::OpenStandardInput()
function Read-Exactly([int]$count) {
  $buffer = New-Object byte[] $count
  $have = 0
  while ($have -lt $count) {
    $n = $in.Read($buffer, $have, $count - $have)
    if ($n -le 0) { exit }
    $have += $n
  }
  , $buffer
}

while ($true) {
  $header = Read-Exactly 4
  [array]::Reverse($header)
  $png = Read-Exactly ([BitConverter]::ToInt32($header, 0))
  $words = @()
  try {
    $memory = New-Object IO.MemoryStream (, $png)
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
    $decoder = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Wait-Op ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-Op ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $line = 0
    foreach ($l in $result.Lines) {
      foreach ($w in $l.Words) {
        $r = $w.BoundingRect
        # Only ASCII goes down the pipe: anything else is escaped, whatever the console's code page.
        $text = [regex]::Replace($w.Text.Replace('\', '\\').Replace('"', '\"'), '[^\x20-\x7e]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
        $words += '{{"t":"{0}","l":{1},"x":{2},"y":{3},"w":{4},"h":{5}}}' -f $text, $line, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height
      }
      $line++
    }
  } catch {}
  [Console]::Out.WriteLine('[' + ($words -join ',') + ']')
  [Console]::Out.Flush()
}
