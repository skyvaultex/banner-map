param(
  [Parameter(Mandatory = $true)]
  [string]$ProjectRoot,

  [Parameter(Mandatory = $true)]
  [string]$DownloadedOriginals,

  [string]$PublicBaseUrl = 'https://pub-c167fc28e78d44fa9ccf8c30ae4ea65b.r2.dev/searchpages/state-guides',

  [switch]$SkipImageOptimization
)

$ErrorActionPreference = 'Stop'

$outputRoot = Join-Path $ProjectRoot 'state-page-output'
$cssPath = Join-Path $ProjectRoot 'jobboardly-state-pages\state-pages.css'
$assetRoot = Join-Path $ProjectRoot 'state-page-images'
$originalRoot = Join-Path $assetRoot 'originals'
$optimizedRoot = Join-Path $assetRoot 'optimized'
$manifestPath = Join-Path $outputRoot 'state-guide-image-manifest.csv'
$reportPath = Join-Path $outputRoot 'state-guide-revision-report.json'

$imageCatalog = @(
  [pscustomobject]@{
    Source = '02afd1d2-3f2b-44af-b732-46626755e6f8.png'
    File = 'physical-therapist-care-plan-consultation.webp'
    Alt = 'Physical therapist discussing a treatment plan with two patients in a rehabilitation clinic.'
  },
  [pscustomobject]@{
    Source = '1409a750-9df3-4b3c-9493-e614aae9dacc.png'
    File = 'therapist-assisting-patient-with-walker.webp'
    Alt = 'Rehabilitation professional assisting a patient who is practicing walking with a walker.'
  },
  [pscustomobject]@{
    Source = '262cb158-3dc5-46dc-91d2-680747493dc5.png'
    File = 'therapists-reviewing-treatment-plan.webp'
    Alt = 'Two physical therapy professionals reviewing a treatment plan together at a clinic workstation.'
  },
  [pscustomobject]@{
    Source = '3033ec4f-65e7-47bc-b390-ee834603578e.png'
    File = 'physical-therapist-consulting-with-patients.webp'
    Alt = 'Physical therapist consulting with two patients in a rehabilitation clinic.'
  },
  [pscustomobject]@{
    Source = '61cfb3c3-539c-4b89-b497-5a6bc140ccf0.png'
    File = 'rehabilitation-team-care-planning.webp'
    Alt = 'Rehabilitation professionals collaborating on patient care plans at a clinic workstation.'
  },
  [pscustomobject]@{
    Source = 'article-career.png'
    File = 'physical-therapist-arriving-at-clinic.webp'
    Alt = 'Physical therapist arriving for work in a bright rehabilitation clinic.'
  },
  [pscustomobject]@{
    Source = 'article-new-grad.png'
    File = 'therapists-discussing-patient-care.webp'
    Alt = 'Two physical therapy professionals discussing patient care in a rehabilitation clinic.'
  },
  [pscustomobject]@{
    Source = 'b3f4207b-ddcc-4199-add9-47cda404affa.png'
    File = 'diverse-physical-therapy-team.webp'
    Alt = 'A diverse team of physical therapy professionals standing together in a rehabilitation clinic.'
  },
  [pscustomobject]@{
    Source = 'b6558ea2-3678-4e1f-8b2a-cb138edf5411.png'
    File = 'therapist-guiding-balance-exercise.webp'
    Alt = 'Physical therapist guiding a patient through a standing balance exercise in a clinic.'
  },
  [pscustomobject]@{
    Source = 'bd7bfab2-a33d-463b-965c-d1a5ebac85f3.png'
    File = 'rehabilitation-staff-collaboration.webp'
    Alt = 'Physical therapy staff members collaborating at a rehabilitation clinic workstation.'
  },
  [pscustomobject]@{
    Source = 'e96994ca-39b0-4461-8a6a-b16731a9539b.png'
    File = 'physical-therapy-team-reviewing-tablet.webp'
    Alt = 'A physical therapy team reviewing clinical information on a tablet.'
  },
  [pscustomobject]@{
    Source = 'ec76b4e9-d573-41c2-b7db-08914d3d8fcf.png'
    File = 'therapist-providing-home-walking-support.webp'
    Alt = 'Rehabilitation professional supporting an older patient who is walking with a cane at home.'
  }
)

foreach ($requiredPath in @($outputRoot, $cssPath, $DownloadedOriginals)) {
  if (-not (Test-Path -LiteralPath $requiredPath)) {
    throw "Required path not found: $requiredPath"
  }
}

New-Item -ItemType Directory -Force -Path $originalRoot, $optimizedRoot | Out-Null

foreach ($image in $imageCatalog) {
  $sourcePath = Join-Path $DownloadedOriginals $image.Source
  if (-not (Test-Path -LiteralPath $sourcePath)) {
    throw "Missing source image: $sourcePath"
  }

  $preservedPath = Join-Path $originalRoot $image.Source
  if (-not (Test-Path -LiteralPath $preservedPath)) {
    Copy-Item -LiteralPath $sourcePath -Destination $preservedPath
  }

  $optimizedPath = Join-Path $optimizedRoot $image.File
  if (-not $SkipImageOptimization) {
    & ffmpeg -y -loglevel error -i $sourcePath -vf "scale='min(1600,iw)':-2" -c:v libwebp -quality 82 -compression_level 6 -preset photo $optimizedPath
    if ($LASTEXITCODE -ne 0) {
      throw "ffmpeg failed for $sourcePath"
    }
  }

  if (-not (Test-Path -LiteralPath $optimizedPath)) {
    throw "Optimized image not found: $optimizedPath"
  }

  $probeJson = & ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of json $optimizedPath
  if ($LASTEXITCODE -ne 0) {
    throw "ffprobe failed for $optimizedPath"
  }
  $stream = ($probeJson | ConvertFrom-Json).streams[0]
  $image | Add-Member -NotePropertyName Width -NotePropertyValue ([int]$stream.width) -Force
  $image | Add-Member -NotePropertyName Height -NotePropertyValue ([int]$stream.height) -Force
}

$pages = foreach ($file in Get-ChildItem -LiteralPath $outputRoot -Filter '*.html' -File -Recurse) {
  $html = Get-Content -Raw -LiteralPath $file.FullName
  $stateMatch = [regex]::Match($html, '<article\s+class="pcs-state-page"\s+data-state="(?<state>[^"]+)"')
  if (-not $stateMatch.Success) {
    throw "Could not find data-state in $($file.FullName)"
  }

  [pscustomobject]@{
    StateName = $stateMatch.Groups['state'].Value
    PageSlug = $file.BaseName
    File = $file
    Html = $html
  }
}

$pages = @($pages | Sort-Object StateName)
if ($pages.Count -ne 51) {
  throw "Expected 51 state guide HTML files, found $($pages.Count)."
}

$manifest = for ($index = 0; $index -lt $pages.Count; $index++) {
  # A fixed coprime step distributes adjacent alphabetical states across the full library.
  $imageIndex = (($index * 5) + 3) % $imageCatalog.Count
  $image = $imageCatalog[$imageIndex]
  [pscustomobject]@{
    StateName = $pages[$index].StateName
    PageSlug = $pages[$index].PageSlug
    ImageFilename = $image.File
    PublicImageURL = "$PublicBaseUrl/$($image.File)"
    AltText = $image.Alt
    Width = $image.Width
    Height = $image.Height
    SourceFilename = $image.Source
  }
}

$manifest | Export-Csv -LiteralPath $manifestPath -NoTypeInformation -Encoding utf8

$errors = [System.Collections.Generic.List[string]]::new()
for ($index = 0; $index -lt $pages.Count; $index++) {
  $page = $pages[$index]
  $assignment = $manifest[$index]
  $withoutHero = [regex]::Replace(
    $page.Html,
    '(?s)\s*<figure\s+class="state-hero"[^>]*>.*?</figure>\s*',
    "`r`n"
  )

  $faqMatch = [regex]::Match($withoutHero, '(?m)^(?<indent>[ \t]*)<section\s+id="[^"]+-faq"')
  if (-not $faqMatch.Success) {
    $errors.Add("FAQ section not found: $($page.File.FullName)")
    continue
  }

  $indent = $faqMatch.Groups['indent'].Value
  $figure = @(
    "${indent}<figure class=`"state-hero`">",
    "${indent}  <img src=`"$($assignment.PublicImageURL)`" alt=`"$($assignment.AltText)`" width=`"$($assignment.Width)`" height=`"$($assignment.Height)`" loading=`"lazy`" decoding=`"async`">",
    "${indent}</figure>",
    ''
  ) -join "`r`n"

  $updated = $withoutHero.Insert($faqMatch.Index, $figure)
  Set-Content -LiteralPath $page.File.FullName -Value $updated -Encoding utf8 -NoNewline
}

if ($errors.Count -gt 0) {
  throw ($errors -join [Environment]::NewLine)
}

$css = Get-Content -Raw -LiteralPath $cssPath
if ($css -notmatch '(?s)\.pcs-state-page \.resource-links a,.*?text-decoration: none;\s*font-weight: 400;') {
  $css = [regex]::Replace(
    $css,
    '(?s)(\.pcs-state-page \.resource-links a,\s*\.pcs-state-page \.resource-links \.resource-link-pending \{.*?text-decoration: none;)',
    '$1' + "`r`n  font-weight: 400;",
    1
  )
}
$strongSelector = ".pcs-state-page .resource-links a > strong,`r`n.pcs-state-page .resource-links .resource-link-pending > strong {"
$css = $css -replace '\.pcs-state-page \.resource-links strong \{', $strongSelector
Set-Content -LiteralPath $cssPath -Value $css -Encoding utf8 -NoNewline

$validationErrors = [System.Collections.Generic.List[string]]::new()
foreach ($assignment in $manifest) {
  $filePath = Join-Path (Join-Path $outputRoot $assignment.PageSlug) "$($assignment.PageSlug).html"
  if (-not (Test-Path -LiteralPath $filePath)) {
    $validationErrors.Add("Missing HTML file: $filePath")
    continue
  }

  $html = Get-Content -Raw -LiteralPath $filePath
  if ([regex]::Matches($html, '<figure\s+class="state-hero"').Count -ne 1) {
    $validationErrors.Add("Expected one state-hero figure: $filePath")
  }
  if ($html -notmatch '(?s)</figure>\s*<section\s+id="[^"]+-faq"') {
    $validationErrors.Add("Editorial image is not immediately before FAQ: $filePath")
  }
  $expectedSourcePattern = [regex]::Escape("src=`"$($assignment.PublicImageURL)`"")
  if ($html -notmatch $expectedSourcePattern) {
    $validationErrors.Add("Manifest URL mismatch: $filePath")
  }
  if ($html -notmatch 'width="\d+"\s+height="\d+"\s+loading="lazy"\s+decoding="async"') {
    $validationErrors.Add("Missing production image attributes: $filePath")
  }
  if ($html -match '(?i)[A-Z]:\\|file://') {
    $validationErrors.Add("Local filesystem path found: $filePath")
  }
  $resourceNav = [regex]::Match($html, '(?s)<nav\s+class="resource-links".*?</nav>')
  if (-not $resourceNav.Success -or
      [regex]::Matches($resourceNav.Value, '<strong>[^<]+</strong>').Count -ne 3 -or
      [regex]::Matches($resourceNav.Value, '<span>[^<]+</span>').Count -ne 3) {
    $validationErrors.Add("Resource card markup is inconsistent: $filePath")
  }
}

for ($index = 1; $index -lt $manifest.Count; $index++) {
  if ($manifest[$index - 1].ImageFilename -eq $manifest[$index].ImageFilename) {
    $validationErrors.Add("Adjacent states share an image: $($manifest[$index - 1].StateName), $($manifest[$index].StateName)")
  }
}

$report = [ordered]@{
  GeneratedAt = (Get-Date).ToString('o')
  GuideCount = $pages.Count
  ImageCount = $imageCatalog.Count
  Manifest = $manifestPath
  OptimizedImageDirectory = $optimizedRoot
  OriginalImageDirectory = $originalRoot
  CssPath = $cssPath
  ValidationPassed = ($validationErrors.Count -eq 0)
  Errors = @($validationErrors)
}
$report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $reportPath -Encoding utf8

if ($validationErrors.Count -gt 0) {
  throw ($validationErrors -join [Environment]::NewLine)
}

Write-Output "Updated $($pages.Count) state guides."
Write-Output "Manifest: $manifestPath"
Write-Output "Optimized images: $optimizedRoot"
Write-Output "Validation: passed"
