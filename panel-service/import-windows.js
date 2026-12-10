const powershell = String.raw`
$ErrorActionPreference = 'Stop'
function Scalar($value) {
  if ($value -is [string] -or $value -is [ValueType]) { return $value }
  return $null
}
function Item($value) {
  return @{
    instance_id = Scalar $value.instance_id
    item_id = Scalar $value.item_id
    equipped_on = Scalar $value.equipped_on
    level = Scalar $value.level
    enhance_level = Scalar $value.enhance_level
  }
}
try {
  $path = $env:AZUR_FILE
  if (-not $path) { $path = Read-Host 'Path to data.json' }
  $file = Get-Item -LiteralPath $path
  if ($file.PSIsContainer -or $file.Length -gt 20971520) { throw 'Choose a JSON file up to 20 MiB.' }
  $data = [IO.File]::ReadAllText($file.FullName) | ConvertFrom-Json
  if ($data.format -cne 'yoyo-data' -or $data.schema_version -notin @(1, 2) -or $data.characters -isnot [array] -or $data.characters.Count -notin (1..64)) {
    throw 'Expected a yoyo-data v1/v2 export with 1 to 64 characters.'
  }
  if ($data.schema_version -eq 1 -and ($data.items -isnot [array] -or $data.gacha -isnot [array])) {
    throw 'Missing required yoyo-data v1 arrays.'
  }
  $rows = @(foreach ($row in $data.characters) {
    $record = @{ id = Scalar $row.id; instance_id = Scalar $row.instance_id; level = Scalar $row.level; rank = Scalar $row.rank }
    if ($data.schema_version -eq 2) {
      foreach ($key in @('hp','attack','defense','atk','def','crit_rate','crit_damage')) {
        foreach ($source in @($row, $row.attributes, $row.stats)) {
          if ($null -ne $source -and $null -ne $source.$key) {
            $record[$key] = Scalar $source.$key
            break
          }
        }
      }
      if ($null -ne $row.item) { $record.item = Item $row.item }
      $record.equipment = @(foreach ($entry in @($row.equipment | Select-Object -First 64)) { Item $entry })
    }
    $record
  })
  $timestamp = $data.exported_at
  if ($timestamp -is [datetime]) { $timestamp = $timestamp.ToUniversalTime().ToString('o') }
  $safe = @{
    format = 'yoyo-data'; schema_version = $data.schema_version; account = @{ uid = Scalar $data.account.uid }
    exported_at = Scalar $timestamp; characters = $rows
  }
  if ($data.schema_version -eq 1) {
    $safe.items = @()
    $safe.gacha = @()
    $safe.promilia = @{ loadouts = @{ characters = @(foreach ($loadout in @($data.promilia.loadouts.characters)) {
      if ($loadout.characterInstanceId -notin $rows.instance_id -or $null -eq $loadout.characterInstanceId) { continue }
      @{
        characterId = Scalar $loadout.characterId; characterInstanceId = Scalar $loadout.characterInstanceId
        soulEssenceId = Scalar $loadout.soulEssenceId; petInstanceId = Scalar $loadout.petInstanceId
        ornamentIds = @(foreach ($ornament in @($loadout.ornamentIds | Select-Object -First 20)) { Scalar $ornament })
      }
    }) } }
  } else {
    $safe.equipment = @(foreach ($entry in @($data.equipment)) {
      if ($null -ne $entry.equipped_on -and $entry.equipped_on -in $rows.instance_id) { Item $entry }
    })
  }
  $content = ConvertTo-Json -InputObject $safe -Depth 12 -Compress
  $response = Invoke-RestMethod -Uri $env:AZUR_URL -Method Post -Headers @{Authorization = 'Bearer ' + $env:AZUR_TOKEN} -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($content)) -TimeoutSec 30 -MaximumRedirection 0
  Write-Host ('Imported UID ' + $response.uid + ', characters: ' + $response.saved)
} catch {
  Write-Host ('Import failed: ' + $_.Exception.Message)
  exit 1
}
`

export function windowsScript (origin, token) {
  const url = new URL(origin)
  const loopback = /^(localhost|127\.0\.0\.1)$/.test(url.hostname)
  if (origin !== url.origin || !/^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(origin) ||
      (url.protocol !== 'https:' && !loopback) || !/^qq\.[0-9]{1,24}\.[\w-]{43}$/.test(token)) {
    throw new Error('同步地址或令牌格式有误。')
  }
  return [
    '@echo off',
    'setlocal DisableDelayedExpansion',
    'set "AZUR_SELF=%~f0"',
    'set "AZUR_FILE=%~1"',
    'set "AZUR_URL=' + origin + '/v1/import"',
    'set "AZUR_TOKEN=' + token + '"',
    "powershell.exe -NoLogo -NoProfile -Command \"& ([ScriptBlock]::Create([regex]::Match([IO.File]::ReadAllText($env:AZUR_SELF),'(?ms)^:AZUR_POWERSHELL\\r?\\n(.*)$').Groups[1].Value))\"",
    'set "AZUR_RESULT=%ERRORLEVEL%"',
    'pause',
    'exit /b %AZUR_RESULT%',
    ':AZUR_POWERSHELL',
    powershell.trim().replace(/\r?\n/g, '\r\n'),
    ''
  ].join('\r\n')
}
