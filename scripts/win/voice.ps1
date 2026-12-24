# Windows' own offline voices (Thai: Microsoft Pattara). -Jobs: JSON file with [{ "text", "out" }]
param([string]$Jobs, [string]$Lang = "th-TH", [string]$Voice = "", [double]$Rate = 1.0, [switch]$List)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$all = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices
if ($List) { $all | ForEach-Object { "$($_.Language)`t$($_.DisplayName)" }; exit 0 }
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Result($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(-1); $t.Result }
$pick = if ($Voice) { $all | Where-Object { $_.DisplayName -like "*$Voice*" } | Select-Object -First 1 } else { $all | Where-Object { $_.Language -like "$Lang*" } | Select-Object -First 1 }
if (-not $pick) { [Console]::Error.WriteLine("no $Lang voice is installed"); exit 3 }
$s = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$s.Voice = $pick; $s.Options.SpeakingRate = $Rate
foreach ($job in (Get-Content -Raw -Encoding UTF8 $Jobs | ConvertFrom-Json)) {
  $stream = Wait-Result ($s.SynthesizeTextToStreamAsync($job.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  $null = Wait-Result ($reader.LoadAsync([uint32]$stream.Size)) ([uint32])
  $bytes = New-Object byte[] ([int]$stream.Size); $reader.ReadBytes($bytes)
  [IO.File]::WriteAllBytes($job.out, $bytes)
}
"$($pick.DisplayName) ($($pick.Language))"
