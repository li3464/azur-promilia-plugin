const powershell = String.raw`
$ErrorActionPreference = 'Stop'
function Scalar($value) {
  if ($value -is [string] -or $value -is [ValueType]) { return $value }
  return $null
}
function SelectFields($value, $keys) {
  $record = @{}
  foreach ($key in $keys) {
    if ($null -ne $value.$key) {
      $scalar = Scalar $value.$key
      if ($null -ne $scalar) { $record[$key] = $scalar }
    }
  }
  return $record
}
function PanelMeasure($value) {
  $scalar = Scalar $value
  if ($null -ne $scalar) { return $scalar }
  return SelectFields $value @('key','type','id','attr_id','value','attr_val','attr_value','val','base','base_value','bonus','bonus_value','unit')
}
function Metrics($value) {
  if ($value.attrs -is [array]) { $value = $value.attrs }
  if ($value -is [array]) {
    return ,@(foreach ($entry in $value) { PanelMeasure $entry })
  }
  if ($null -eq $value) { return $null }
  if ($null -ne $value.attr_id -or $null -ne $value.key) { return PanelMeasure $value }
  $record = @{}
  foreach ($key in $value.PSObject.Properties.Name) {
    if ($key -match '^(hp|attack|atk|defense|def|speed|crit_rate|crit_damage|energy_recharge|stagger|[0-9]{1,24})$') {
      $record[$key] = PanelMeasure $value.$key
    }
  }
  return $record
}
function Skills($value) {
  if ($value -is [array]) {
    return ,@(foreach ($entry in $value) { SelectFields $entry @('id','skill_id','slot','level','skill_level','lv') })
  }
  $record = @{}
  foreach ($key in $value.PSObject.Properties.Name) {
    if ($key -match '^[0-9]{1,24}$') {
      $level = Scalar $value.$key
      if ($null -ne $level) { $record[$key] = $level }
      else { $record[$key] = SelectFields $value.$key @('level') }
    }
  }
  return $record
}
function Item($value) {
  if ($null -eq $value) { return $null }
  $record = SelectFields $value @('id','index','guid','item_guid','instance_id','item_id','itemid','config_id','equipped_on','wear_hero','level','lv','enhance_level','rank','advance','grade','quality','rarity','slot','kind','set_id')
  foreach ($key in @('attrs','attributes','main_attrs','main_attr','sub_attrs')) {
    if ($null -ne $value.$key) { $record[$key] = Metrics $value.$key }
  }
  if ($value.affixes -is [array]) {
    $record.affixes = @(foreach ($affix in $value.affixes) {
      SelectFields $affix @('type','id','attr_id','val','value')
    })
  }
  if ($value.infos -is [array]) {
    $record.infos = @(foreach ($info in $value.infos) {
      SelectFields $info @('type','key','val')
    })
  }
  return $record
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
    foreach ($key in @('hero_grade','grade','constellation','favorability_level','favorability_lv','favorability','favor_lv')) {
      if ($null -ne $row.$key) { $record[$key] = Scalar $row.$key }
    }
    if ($null -ne $row.native.favorability_lv) {
      $record.native = SelectFields $row.native @('favorability_lv')
    }
    if ($row.system_skill_levels -is [array]) {
      $record.system_skill_levels = @(foreach ($entry in $row.system_skill_levels) { Scalar $entry })
    }
    if ($data.schema_version -eq 2) {
      foreach ($key in @('hp','attack','defense','atk','def','speed','crit_rate','crit_damage','energy_recharge','stagger')) {
        foreach ($source in @($row, $row.attributes, $row.stats)) {
          if ($null -ne $source -and $null -ne $source.$key) {
            $record[$key] = PanelMeasure $source.$key
            break
          }
        }
      }
      if ($row.PSObject.Properties.Name -contains 'item') { $record.item = Item $row.item }
      if ($null -ne $row.attrs) { $record.attrs = Metrics $row.attrs }
      if ($null -ne $row.skills) { $record.skills = Skills $row.skills }
      if ($row.slots -is [array]) {
        $record.slots = @(foreach ($entry in $row.slots) {
          if ($entry -is [ValueType]) { Scalar $entry }
          else { SelectFields $entry @('id','skill_id','slot','level','skill_level','lv') }
        })
      }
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

  }
  $bindings = @(foreach ($loadout in @($data.promilia.loadouts.characters)) {
    if ($null -ne $loadout.characterInstanceId -and $loadout.characterInstanceId -in $rows.instance_id) {
      $record = SelectFields $loadout @('characterInstanceId','characterId','soulEssenceId','petInstanceId')
      foreach ($key in @('soulEssenceId','petInstanceId')) {
        if ($loadout.PSObject.Properties.Name -contains $key -and $null -eq $loadout.$key) { $record[$key] = $null }
      }
      if ($loadout.ornamentIds -is [array]) { $record.ornamentIds = @(foreach ($ref in @($loadout.ornamentIds | Select-Object -First 16)) { Scalar $ref }) }
      $record
    }
  })
  $ornamentRefs = @($bindings | ForEach-Object { $_.ornamentIds })
  $safe.promilia = @{
    loadouts = @{ characters = $bindings }
    ornaments = @(foreach ($entry in @($data.promilia.ornaments)) {
      if ($null -ne $entry.guid -and $entry.guid -in $ornamentRefs) { Item $entry }
    })
    petIndividuals = @(foreach ($entry in @($data.promilia.petIndividuals)) {
      if ($null -ne $entry.guid -and $entry.guid -in $bindings.petInstanceId) {
        $pet = Item $entry
        $pet + (SelectFields $entry @('favor_lv','favorability_level','favor'))
      }
    })
    heroAttributes = @{ characters = @(foreach ($entry in @($data.promilia.heroAttributes.characters)) {
      if ($null -ne $entry.hero_guid -and $entry.hero_guid -in $rows.instance_id) {
        $hero = SelectFields $entry @('hero_guid','hero_conf_id','type')
        if ($null -ne $entry.attrs) { $hero.attrs = Metrics $entry.attrs }
        if ($null -ne $entry.skills) { $hero.skills = Skills $entry.skills }
        $hero.modules = @(foreach ($module in @($entry.modules)) {
          $record = SelectFields $module @('module_type')
          if ($null -ne $module.attrs) { $record.attrs = Metrics $module.attrs }
          if ($null -ne $module.skills) { $record.skills = Skills $module.skills }
          $record.sub_modules = @(foreach ($sub in @($module.sub_modules)) {
            $subRecord = SelectFields $sub @('sub_module_id')
            if ($null -ne $sub.attrs) { $subRecord.attrs = Metrics $sub.attrs }
            if ($null -ne $sub.skills) { $subRecord.skills = Skills $sub.skills }
            $subRecord
          })
          $record
        })
        $hero
      }
    }) }
  }
  if ($data.schema_version -eq 1) {
    $safe.items = @(foreach ($entry in @($data.items)) {
      $instance = $entry.index
      if ($null -eq $instance) { $instance = $entry.guid }
      if ($null -eq $instance) { $instance = $entry.instance_id }
      if ($null -eq $instance) { $instance = $entry.item_guid }
      if (($null -ne $instance -and $instance -in $bindings.soulEssenceId) -or ($null -ne $entry.equipped_on -and $entry.equipped_on -in $rows.instance_id)) { Item $entry }
    })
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
