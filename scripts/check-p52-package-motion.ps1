param(
  [Parameter(Mandatory=$true)][string]$Fixture,
  [Parameter(Mandatory=$true)][int]$Drawables,
  [int[]]$Ticks=@(1,30,61,90)
)
$ErrorActionPreference='Stop'
$source=(Resolve-Path -LiteralPath $Fixture).Path
$build=Get-Content -LiteralPath $source -Raw | ConvertFrom-Json
$launch=Get-Content -LiteralPath (Join-Path (Split-Path $source) 'launch-result.json') -Raw | ConvertFrom-Json
if(!$build.passed -or !$launch.ok){throw 'Requires a verified package'}
$extracted=Join-Path (Join-Path (Join-Path $build.root $launch.evidencePath) 'extracted') $launch.packageName
$exe=(Get-ChildItem -LiteralPath $extracted -Filter '*.exe' -File | Select-Object -First 1).FullName
if((Get-FileHash -LiteralPath $exe).Hash.ToLower() -ne $launch.trustedPlayerSha256){throw 'Packaged Player identity changed'}
$package=Join-Path $extracted 'game/player-package.json'
$output=Join-Path (Get-Location) ('artifacts/p52-package-motion-'+[guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $output | Out-Null
$receipts=@()
foreach($tick in $Ticks) {
  $info=[Diagnostics.ProcessStartInfo]::new($exe)
  $info.UseShellExecute=$false; $info.CreateNoWindow=$true
  $info.RedirectStandardOutput=$true; $info.RedirectStandardError=$true
  $info.WorkingDirectory=$extracted
  $frame=Join-Path $output "tick-$tick.png"
  foreach($arg in @('--package',$package,'--smoke','2','--smoke-tick',"$tick",'--smoke-capture',$frame)){$info.ArgumentList.Add($arg)}
  $process=[Diagnostics.Process]::new(); $process.StartInfo=$info
  [void]$process.Start()
  $stdout=$process.StandardOutput.ReadToEndAsync(); $stderr=$process.StandardError.ReadToEndAsync()
  if(!$process.WaitForExit(40000)){$process.Kill();throw 'Bounded package motion run timed out'}
  $text=$stdout.GetAwaiter().GetResult(); $errorText=$stderr.GetAwaiter().GetResult()
  $text | Set-Content -LiteralPath (Join-Path $output "tick-$tick.json")
  $errorText | Set-Content -LiteralPath (Join-Path $output "tick-$tick.stderr.txt")
  if($process.ExitCode -ne 0){throw "Packaged Player failed: $errorText"}
  $receipt=$text | ConvertFrom-Json
  if(!$receipt.ok -or $receipt.drawableCount -ne $Drawables -or $receipt.ticksExecuted -ne $tick -or !$receipt.capturedGpuFrame){throw 'Incorrect frame/tick/drawable receipt'}
  $receipts+=@{tick=$tick;receipt=$receipt;frame=$frame;frameSha256=(Get-FileHash -LiteralPath $frame).Hash.ToLower()}
}
@{passed=$true;fixture=$source;executable=$exe;package=$package;receipts=$receipts;visualComparison='PENDING';ownerAcceptance='NOT_RUN'} | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath (Join-Path $output 'receipts.json')
Write-Output $output
