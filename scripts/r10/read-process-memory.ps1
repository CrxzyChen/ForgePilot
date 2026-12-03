$ErrorActionPreference = 'Stop'
while ($null -ne ($request = [Console]::ReadLine())) {
    $ids = ConvertFrom-Json $request
    $rows = @()
    foreach ($targetId in $ids) {
        try {
            $target = [System.Diagnostics.Process]::GetProcessById([int]$targetId)
            $target.Refresh()
            $rows += [ordered]@{ processId = [int]$targetId; privateBytes = $target.PrivateMemorySize64; workingSetBytes = $target.WorkingSet64 }
            $target.Dispose()
        } catch [System.ArgumentException] {
            $rows += [ordered]@{ processId = [int]$targetId; exited = $true }
        }
    }
    [Console]::WriteLine((ConvertTo-Json -InputObject $rows -Compress))
}
