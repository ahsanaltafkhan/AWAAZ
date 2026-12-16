# Rebuilds the report: docx from sections -> Word updates TOC/fields -> PDF preview + page count.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$docx = Resolve-Path (Join-Path $here '..\Awaaz_AWT_Project_Report.docx') -ErrorAction SilentlyContinue
node (Join-Path $here 'build_report.js')
$docx = (Resolve-Path (Join-Path $here '..\Awaaz_AWT_Project_Report.docx')).Path
$pdf = 'D:\Awaaz\.cache\tmp\report_preview.pdf'
$w = New-Object -ComObject Word.Application
$w.Visible = $false; $w.DisplayAlerts = 0
try {
    $doc = $w.Documents.Open($docx)
    $doc.TablesOfContents | ForEach-Object { $_.Update() }
    $doc.Fields.Update() | Out-Null
    $doc.SaveAs2($docx, 16)
    $doc.ExportAsFixedFormat($pdf, 17)
    "pages: " + $doc.ComputeStatistics(2)
    $doc.Close()
} finally { $w.Quit() }
