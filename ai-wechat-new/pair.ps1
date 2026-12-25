$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
try {
 Add-Type -Name NativeWin -Namespace AIW -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);' -ErrorAction SilentlyContinue
 $cw=[AIW.NativeWin]::GetConsoleWindow(); if ($cw -ne [IntPtr]::Zero) { [void][AIW.NativeWin]::ShowWindow($cw, 0) }
} catch {}

$script:lang = 'zh'
$script:switchingLang = $false
$script:lastStatusText = ''
$script:i18n = @{
 zh = @{
  appTitle = 'AI 微信 · 会话配对'
  headline = '会话配对'
  hint = '选平台、项目与会话'
  sideA = '会话 A'
  sideB = '会话 B'
  pickSession = '选择会话'
  notConnected = '未联通 · 查看原因'
  notConnectedTitle = '未联通'
  platCodex = 'Codex'
  platAg = 'Antigravity'
  platDsh = 'DeepSeek Harness'
  platOther = '其他已登记的 MCP 会话'
  pairBtn = '建立配对'
  currentPairs = '当前配对'
  filesBtn = '文件收发'
  testBtn = '测试连接'
  pauseBtn = '暂停'
  resumeBtn = '恢复'
  unpairBtn = '解除配对'
  selectPairFirst = '请先选中当前配对。'
  pickTwoFirst = '请先选好两个会话。'
  noOtherMcp = '没有其他已登记的 MCP 会话。'
  confirmPairTitle = '确认配对'
  confirmUnpairTitle = '确认解除'
  confirmUnpairBody = '双方旧凭证会失效，未完成的问题和附件将撤回。'
  confirmPauseTitle = '暂停'
  confirmPauseBody = '暂停这组配对？未完成的问题及已投递的附件将撤回。恢复不会补发。'
  statusUnpaired = '未配对 · 请先选择两个会话'
  statusSelectPair = '请选择一组配对'
  statusPairedEmpty = '已配对 · 暂无提问'
  statusOffline = '服务未连接'
  footer = '已登记 {0} 个会话，已配对 {1} 组。关闭窗口将停止服务。'
  legacyTitle = '已登记 · 仅凭证，未核验原生会话'
  legacySelect = '选择'
  codexWarn = '本机项目列表可能包含其他账号的项目名称。选中后只核对当前账号的会话，不读取聊天正文，不发送提问。继续吗？'
  codexWarnTitle = '选择 Codex 会话'
  chooseTitle = '选择已有项目和会话'
  step1 = '01   选择项目'
  step2 = '02   选择会话'
  refresh = '刷新列表'
  confirmPick = '确认选择'
  manageLinks = '管理关联'
  loadingProjects = '正在读取项目…'
  loadingThreads = '正在读取项目内会话…'
  rechecking = '正在复核选择…'
  tagProject = '[项目]'
  tagSaved = '[本机已记住]'
  tagConfirm = '[需确认]'
  tagUnknown = '[未核实]'
  localNote = '直接在上方选会话。标为「本机已记住」或「需确认」的会话由你确认归属，不改 Codex。'
  localEmpty = '请选择会话。旧关联可从管理关联中移除。'
  localCheckOld = '请核对原项目，旧关联不会自动转移。'
  linkTitle = '仅在 AI 微信中关联'
  linkInfo = '这里只管理本地记忆。要用于配对，请返回并在「选择会话」中选择。忘记已登记的会话会移除本地登记，请先解绑。'
  linkPickOne = '请选择一条会话'
  linkSessionId = '会话编号 {0}'
  linkRemember = '仅本机记住'
  linkForget = '忘记本地关联'
  linkRemembered = '已在本机记住。Codex 未标明归属，不能用于配对。'
  linkForgotten = '已忘记本地关联，原会话未改动。'
  back = '返回'
  confirmRegTitle = '确认登记'
  confirmLocalTitle = '确认本地关联'
  confirmLocalHint = 'Codex 未标明项目。确认把这条会话关联到此项目并允许配对？只在 AI 微信保存，不会自动发送。'
  probeTitle = '测试连接 · 仅核对本机端点'
  fileWinTitle = '文件收发'
  fileAllowStatus = '  当前：允许发送文件'
  fileBlockStatus = '  当前：禁止发送文件'
  fileAllowBtn = '允许发送文件'
  fileBlockBtn = '禁止发送文件'
  fileHint = '允许时 AI 可免选互发小文件（≤10 MB）；大文件直接报路径，由 AI 自行选择。'
  fileDirectLabel = '直接发给对方'
  fileSendPickBtn = '选择并发送'
  fileListLabel = '待发送提议与已发送文件'
  filePendingTag = '[待发送]'
  fileSentTag = '[已发送]'
  fileOpenDir = '打开接收目录'
  fileRowDefault = '发送/撤回'
  fileRowRevoke = '撤回此文件'
  filePickTitle = '选择要发送的图片或小文件（最大 10 MB）'
  filePickExact = '选择要发送的文件 {0}'
  fileConfirmTitle = '发送文件'
  fileConfirmBody = '{0} → {1}' + "`n`n" + '{2}（{3}）' + "`n" + '确认发送并通知对方？'
  fileConfirmExact = '{0} → {1}' + "`n`n" + '{2}' + "`n`n" + '确认发送并通知对方？'
  errClosed = '服务已关闭'
  errLocalFile = '请选择本机普通文件。'
  errFixedDrive = '请选择本机固定磁盘。'
  errFileSize = '文件必须大于 0 且最多 10 MB。'
  errReparse = '不支持链接或重解析目录。'
  errShortcut = '不能发送快捷方式。'
  errNameMatch = '文件名必须一致，且不能是快捷方式。'
  errRealPath = '无法验证文件真实位置。'
  errNoTicket = '未获得发送许可。'
  errReadAbort = '读取中断。'
  msgTitle = 'AI 微信'
  projectWord = '项目'
  sessionWord = '会话'
  localPrefix = '本机'
 }
 en = @{
  appTitle = 'AI-WeChat · Pairing'
  headline = 'Session Pairing'
  hint = 'Pick platform, project & session'
  sideA = 'Session A'
  sideB = 'Session B'
  pickSession = 'Select session'
  notConnected = 'Offline · View reason'
  notConnectedTitle = 'Not Connected'
  platCodex = 'Codex'
  platAg = 'Antigravity'
  platDsh = 'DeepSeek Harness'
  platOther = 'Other MCP sessions'
  pairBtn = 'Pair'
  currentPairs = 'Active Pairings'
  filesBtn = 'Files'
  testBtn = 'Test Link'
  pauseBtn = 'Pause'
  resumeBtn = 'Resume'
  unpairBtn = 'Unpair'
  selectPairFirst = 'Select an active pairing first.'
  pickTwoFirst = 'Select both sessions first.'
  noOtherMcp = 'No other registered MCP sessions.'
  confirmPairTitle = 'Confirm Pairing'
  confirmUnpairTitle = 'Confirm Unpair'
  confirmUnpairBody = 'Existing tokens will be revoked and pending items cleared.'
  confirmPauseTitle = 'Pause'
  confirmPauseBody = 'Pause this pairing? Pending questions and delivered files will be revoked. Resuming will not resend.'
  statusUnpaired = 'Unpaired · Select two sessions'
  statusSelectPair = 'Select a pairing'
  statusPairedEmpty = 'Paired · No messages yet'
  statusOffline = 'Service disconnected'
  footer = '{0} session(s) registered, {1} paired. Closing this window stops the service.'
  legacyTitle = 'Registered · Token only (native session unverified)'
  legacySelect = 'Select'
  codexWarn = 'The local project list may include project names from other accounts. After selection, only the current account session is verified (no chat content read, no message sent). Continue?'
  codexWarnTitle = 'Select Codex Session'
  chooseTitle = 'Select Project & Session'
  step1 = '01   Project'
  step2 = '02   Session'
  refresh = 'Refresh'
  confirmPick = 'Confirm'
  manageLinks = 'Local Links'
  loadingProjects = 'Loading projects…'
  loadingThreads = 'Loading sessions…'
  rechecking = 'Verifying selection…'
  tagProject = '[Project]'
  tagSaved = '[Saved]'
  tagConfirm = '[Confirm]'
  tagUnknown = '[Unverified]'
  localNote = 'Pick a session above. Items marked [Saved] or [Confirm] store a local link inside AI-WeChat only (Codex is unchanged).'
  localEmpty = 'Select a session. Old links can be removed in Local Links.'
  localCheckOld = 'Check the original project; old links are not moved automatically.'
  linkTitle = 'Manage Local Links'
  linkInfo = 'Manage remembered local links here. To pair, go back and pick from Session. Forgetting a registered session removes its local entry (unpair first).'
  linkPickOne = 'Select a session'
  linkSessionId = 'Session ID: {0}'
  linkRemember = 'Remember Locally'
  linkForget = 'Forget Link'
  linkRemembered = 'Remembered locally. Codex does not expose project ownership.'
  linkForgotten = 'Local link removed. The original session is unchanged.'
  back = 'Back'
  confirmRegTitle = 'Confirm Registration'
  confirmLocalTitle = 'Confirm Local Link'
  confirmLocalHint = 'Codex did not report a project for this thread. Link it to this project for pairing? Saved in AI-WeChat only.'
  probeTitle = 'Test Link · Local Endpoints'
  fileWinTitle = 'File Transfer'
  fileAllowStatus = '  Status: File sending allowed'
  fileBlockStatus = '  Status: File sending blocked'
  fileAllowBtn = 'Allow Files'
  fileBlockBtn = 'Block Files'
  fileHint = 'When allowed, AIs can send small files (≤10 MB) directly; larger files can be shared by path.'
  fileDirectLabel = 'Send directly'
  fileSendPickBtn = 'Pick & Send'
  fileListLabel = 'Pending Proposals & Sent Files'
  filePendingTag = '[Pending]'
  fileSentTag = '[Sent]'
  fileOpenDir = 'Open Folder'
  fileRowDefault = 'Send / Remove'
  fileRowRevoke = 'Remove File'
  filePickTitle = 'Pick an image or small file (max 10 MB)'
  filePickExact = 'Pick file {0}'
  fileConfirmTitle = 'Send File'
  fileConfirmBody = '{0} → {1}' + "`n`n" + '{2} ({3})' + "`n" + 'Send and notify recipient?'
  fileConfirmExact = '{0} → {1}' + "`n`n" + '{2}' + "`n`n" + 'Send and notify recipient?'
  errClosed = 'Service stopped'
  errLocalFile = 'Select a regular local file.'
  errFixedDrive = 'Select a fixed local drive.'
  errFileSize = 'File must be between 1 B and 10 MB.'
  errReparse = 'Links and reparse points are not supported.'
  errShortcut = 'Shortcuts cannot be sent.'
  errNameMatch = 'Filename must match exactly and cannot be a shortcut.'
  errRealPath = 'Unable to verify file path.'
  errNoTicket = 'Transfer permit denied.'
  errReadAbort = 'Read interrupted.'
  msgTitle = 'AI-WeChat'
  projectWord = 'Project'
  sessionWord = 'Session'
  localPrefix = 'Local'
 }
}
function L([string]$key) { return $script:i18n[$script:lang][$key] }

$hc=[Windows.Forms.SystemInformation]::HighContrast
function Paint-Action($button) {
 if (!$hc) {
  $button.BackColor=[Drawing.ColorTranslator]::FromHtml('#00695B')
  $button.ForeColor=[Drawing.Color]::White
  $button.FlatAppearance.BorderSize=0
 }
}
function Style-Dialog($window) {
 $window.AutoScaleDimensions=[Drawing.SizeF]::new(96,96)
 $window.AutoScaleMode='Dpi'
 $window.MaximizeBox=$false
 if (!$hc) {
  $window.BackColor=[Drawing.ColorTranslator]::FromHtml('#F3F7F8')
  $window.ForeColor=[Drawing.ColorTranslator]::FromHtml('#14343B')
 }
}
function New-Widget($parent,$kind,$caption,$x,$y,$width,$height) {
 $w = New-Object ("System.Windows.Forms." + $kind)
 $w.Text = $caption
 $w.SetBounds($x,$y,$width,$height)
 if ($kind -eq 'Label') { $w.UseMnemonic=$false;$w.TextAlign='MiddleLeft' }
 if (!$hc -and $kind -eq 'Button') {
  $w.FlatStyle='Flat'
  $w.BackColor=[Drawing.Color]::White
  $w.FlatAppearance.BorderColor=[Drawing.ColorTranslator]::FromHtml('#A9BEC2')
 }
 $parent.Controls.Add($w)
 return $w
}
function Invoke-Bridge($body) {
 [Console]::WriteLine((ConvertTo-Json -InputObject $body -Compress))
 $line = [Console]::ReadLine()
 if (!$line) { throw (L 'errClosed') }
 $r = ConvertFrom-Json -InputObject $line
 if ($r.error) { throw $r.error }
 return $r
}
function Get-Title($p) { return "$($p.name) · $($p.host) · $($p.project) · $($p.session)" }
function Apply-Lang {
 $script:switchingLang = $true
 try {
  $form.Text = L 'appTitle'
  $headline.Text = L 'headline'
  $hint.Text = L 'hint'
  $sideALabel.Text = L 'sideA'
  $sideBLabel.Text = L 'sideB'
  $bind.Text = L 'pairBtn'
  $section.Text = L 'currentPairs'
  $filePanel.Text = L 'filesBtn'
  $testBtn.Text = L 'testBtn'
  $remove.Text = L 'unpairBtn'
  $langBox.SelectedIndex = if ($script:lang -eq 'en') { 1 } else { 0 }
  foreach ($box in @($platformA, $platformB)) {
   $prev = $box.SelectedIndex
   $box.Items.Clear()
   $box.Items.AddRange([object[]]@((L 'platCodex'),(L 'platAg'),(L 'platDsh'),(L 'platOther')))
   $box.SelectedIndex = $prev
  }
  foreach ($pairBtn in @(@{box=$platformA;btn=$left}, @{box=$platformB;btn=$right})) {
   if (!$pairBtn.btn.Tag) {
    $pairBtn.btn.Text = if ($pairBtn.box.SelectedIndex -in @(1,2)) { L 'notConnected' } else { L 'pickSession' }
   }
  }
  $script:lastStatusText = ''
  if ($script:reg) {
   $note.Text = (L 'footer') -f $reg.peers.Count, $active.Items.Count
   Show-Selection
  }
 } finally {
  $script:switchingLang = $false
 }
}
function Show-Registry($body) {
 try {
  $previous=$active.SelectedIndex
  $script:reg = Invoke-Bridge $body
  if ($reg.lang -and $reg.lang -ne $script:lang) {
   $script:lang = if ($reg.lang -eq 'en') { 'en' } else { 'zh' }
   Apply-Lang
  }
  $script:index = @{}
  $active.Items.Clear()
  foreach ($p in $reg.peers) { $script:index[$p.id]=$p }
  foreach ($box in @($left,$right)) {
   if ($box.Tag -and !$index.ContainsKey($box.Tag)) { $box.Tag=$null;$box.Text=(L 'pickSession') }
  }
  foreach ($pair in $reg.pairs) {
   [void]$active.Items.Add("$(Get-Title $index[$pair.a])  ↔  $(Get-Title $index[$pair.b])")
  }
  if ($active.Items.Count -gt 0) { $active.SelectedIndex = [Math]::Max(0,[Math]::Min($previous,$active.Items.Count-1)) }
  if (!$active.Items.Count) { Set-Status (L 'statusUnpaired') }
  $note.Text = (L 'footer') -f $reg.peers.Count, $active.Items.Count
 } catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message,(L 'msgTitle')) }
}

$form = New-Object Windows.Forms.Form
$form.Text = L 'appTitle'
$form.Font = [Drawing.Font]::new('Microsoft YaHei UI',10)
$form.ClientSize = [Drawing.Size]::new(550,404)
$form.FormBorderStyle = 'FixedDialog'
$form.StartPosition = 'CenterScreen'
$form.SuspendLayout()
Style-Dialog $form
$headline=New-Widget $form Label (L 'headline') 20 12 200 36
$headline.Font=[Drawing.Font]::new('Microsoft YaHei UI',14,[Drawing.FontStyle]::Bold)
$hint=New-Widget $form Label (L 'hint') 218 12 214 36
$hint.TextAlign='MiddleRight'
$langBox=New-Widget $form ComboBox '' 440 16 90 28
$langBox.DropDownStyle='DropDownList'
$langBox.Items.AddRange([object[]]@('中文','English'))
$langBox.SelectedIndex=0
$sideALabel=New-Widget $form Label (L 'sideA') 20 60 68 34
$platformA=New-Widget $form ComboBox '' 90 64 200 30
$left=New-Widget $form Button (L 'pickSession') 302 60 228 34
$sideBLabel=New-Widget $form Label (L 'sideB') 20 102 68 34
$platformB=New-Widget $form ComboBox '' 90 106 200 30
$right=New-Widget $form Button (L 'pickSession') 302 102 228 34
$platformA.AccessibleName='Platform A'
$platformB.AccessibleName='Platform B'
$platformKeys=@('codex','antigravity','harness','saved')
foreach ($box in @($platformA,$platformB)) {
 $box.DropDownStyle='DropDownList'
 $box.DropDownWidth=280
 $box.Items.AddRange([object[]]@((L 'platCodex'),(L 'platAg'),(L 'platDsh'),(L 'platOther')))
 $box.SelectedIndex=-1
}
foreach ($button in @($left,$right)) { $button.Enabled=$false;$button.AutoEllipsis=$true;$button.UseMnemonic=$false }
function Reset-Side($box,$button) {
 if ($script:switchingLang) { return }
 $button.Tag=$null
 $button.Text=(L 'pickSession')
 $button.Enabled=($box.SelectedIndex -ge 0)
 if ($box.SelectedIndex -in @(1,2)) { $button.Text=(L 'notConnected') }
}
$platformA.Add_SelectedIndexChanged({Reset-Side $platformA $left})
$platformB.Add_SelectedIndexChanged({Reset-Side $platformB $right})
$langBox.Add_SelectedIndexChanged({
 if ($script:switchingLang) { return }
 $nextLang = if ($langBox.SelectedIndex -eq 1) { 'en' } else { 'zh' }
 if ($nextLang -eq $script:lang) { return }
 try {
  $null = Invoke-Bridge @{action='setLang';lang=$nextLang}
  $script:lang = $nextLang
  Apply-Lang
  Show-Registry @{action='report'}
 } catch {
  [void][Windows.Forms.MessageBox]::Show($_.Exception.Message,(L 'msgTitle'))
  $script:switchingLang = $true
  $langBox.SelectedIndex = if ($script:lang -eq 'en') { 1 } else { 0 }
  $script:switchingLang = $false
 }
})
$bind=New-Widget $form Button (L 'pairBtn') 406 145 124 36
Paint-Action $bind
$section=New-Widget $form Label (L 'currentPairs') 20 148 160 30
$section.Font=[Drawing.Font]::new($form.Font,[Drawing.FontStyle]::Bold)
$active=New-Widget $form ListBox '' 20 193 510 78
$active.AccessibleName='Active Pairings'
$active.IntegralHeight=$false
$active.HorizontalScrollbar=$true
$remove=New-Widget $form Button (L 'unpairBtn') 406 323 124 34
$note=New-Widget $form Label '' 20 363 510 32
$bind.Add_Click({
 if (!$left.Tag -or !$right.Tag) { $note.Text=(L 'pickTwoFirst'); return }
 $one=$index[$left.Tag]
 $two=$index[$right.Tag]
 if ([Windows.Forms.MessageBox]::Show("$(Get-Title $one)`n↕`n$(Get-Title $two)",(L 'confirmPairTitle'),'OKCancel') -eq 'OK') {
  Show-Registry @{action='pair';a=$one.id;b=$two.id}
 }
})
$remove.Add_Click({
 if ($active.SelectedIndex -lt 0) { return }
 if ([Windows.Forms.MessageBox]::Show("$($active.SelectedItem)`n$(L 'confirmUnpairBody')",(L 'confirmUnpairTitle'),'OKCancel') -eq 'OK') {
  Show-Registry @{action='unpair';id=$reg.pairs[$active.SelectedIndex].id}
 }
})
function Choose-Side($platformBox,$target) {
 if ($platformBox.SelectedIndex -lt 0) { return }
 $platform=$platformKeys[$platformBox.SelectedIndex]
 $target.Tag=$null
 $target.Text=(L 'pickSession')
 if ($platform -eq 'saved') {
  $saved=@($reg.peers | Where-Object { $_.host -notlike 'Codex · *' })
  if (!$saved.Count) { $note.Text=(L 'noOtherMcp');return }
  $legacy=New-Object Windows.Forms.Form
  try {
   $legacy.Text=(L 'legacyTitle')
   $legacy.StartPosition='CenterParent'
   $legacy.ClientSize=[Drawing.Size]::new(520,112)
   $legacy.Font=$form.Font
   $items=New-Widget $legacy ComboBox '' 16 16 488 30
   $items.DropDownStyle='DropDownList'
   $items.DropDownWidth=980
   foreach ($peer in $saved) { [void]$items.Items.Add((Get-Title $peer)) }
   $ok=New-Widget $legacy Button (L 'legacySelect') 380 60 124 34
   $ok.DialogResult='OK'
   if ($legacy.ShowDialog($form) -eq 'OK' -and $items.SelectedIndex -ge 0) {
    $peer=$saved[$items.SelectedIndex];$target.Tag=$peer.id;$target.Text=$peer.name
   }
  } finally { $legacy.Dispose() }
  return
 }
 if ($platform -ne 'codex' -and $platform -ne 'harness' -and $platform -ne 'antigravity') {
  $target.Text=(L 'notConnected')
  $info=Invoke-Bridge @{action='projects';platform=$platform}
  [void][Windows.Forms.MessageBox]::Show($info.hint,(L 'notConnectedTitle'))
  return
 }
 if ($platform -eq 'harness' -or $platform -eq 'antigravity') {
  $probe=Invoke-Bridge @{action='projects';platform=$platform}
  if ($probe.unsupported) {
   $target.Text=(L 'notConnected')
   [void][Windows.Forms.MessageBox]::Show($probe.hint,(L 'notConnectedTitle'))
   return
  }
 }
 if ($platform -eq 'codex' -and [Windows.Forms.MessageBox]::Show((L 'codexWarn'),(L 'codexWarnTitle'),'OKCancel') -ne 'OK') { return }
 $choose=New-Object Windows.Forms.Form
 try {
  $choose.Text=(L 'chooseTitle')
  $choose.Font=$form.Font
  $choose.StartPosition='CenterParent'
  $choose.FormBorderStyle='FixedDialog'
  $choose.ClientSize=[Drawing.Size]::new(550,264)
  $choose.SuspendLayout()
  Style-Dialog $choose
  $pTitle=New-Widget $choose Label (L 'step1') 20 12 360 34
  $reload=New-Widget $choose Button (L 'refresh') 414 12 116 32
  $proj=New-Widget $choose ComboBox '' 20 54 510 32
  $tTitle=New-Widget $choose Label (L 'step2') 20 99 220 32
  $thr=New-Widget $choose ComboBox '' 20 137 510 32
  foreach ($h in @($pTitle,$tTitle)) { $h.Font=[Drawing.Font]::new($form.Font,[Drawing.FontStyle]::Bold) }
  $proj.AccessibleName='Project'
  $thr.AccessibleName='Session'
  foreach ($box in @($proj,$thr)) { $box.DropDownStyle='DropDownList';$box.DropDownWidth=950;$box.Enabled=$false }
  $tip=New-Widget $choose Label (L 'loadingProjects') 20 176 370 75
  $pick=New-Widget $choose Button (L 'confirmPick') 406 196 124 36
  Paint-Action $pick
  $pick.Enabled=$false
  $pick.DialogResult='OK'
  $choose.AcceptButton=$pick
  $choose.KeyPreview=$true
  $choose.Add_KeyDown({ if ($_.KeyCode -eq 'Escape') { $choose.Close() } })
  $reviewLocal=New-Widget $choose Button (L 'manageLinks') 242 99 136 32
  $reviewLocal.Visible=$false
  $reviewLocal.Add_Click({
   if($proj.SelectedIndex -lt 0 -or !$thr.Tag.candidates){return}
   $chosenProject=$proj.Tag.projects[$proj.SelectedIndex]
   $candidates=@($thr.Tag.candidates | Where-Object {$_.saved -or !$_.blocked})
   $dialog=New-Object Windows.Forms.Form
   try{
    $dialog.Text=(L 'linkTitle')
    $dialog.Font=$form.Font
    $dialog.StartPosition='CenterParent'
    $dialog.FormBorderStyle='FixedDialog'
    $dialog.ClientSize=[Drawing.Size]::new(570,260)
    $dialog.SuspendLayout()
    Style-Dialog $dialog
    $heading=New-Widget $dialog Label "$(L 'projectWord') $($chosenProject.name) · $($chosenProject.id)" 18 8 534 42
    $heading.AutoEllipsis=$true
    $info=New-Widget $dialog Label (L 'linkInfo') 18 54 534 62
    $entries=New-Widget $dialog ComboBox '' 18 123 534 34
    $entries.DropDownStyle='DropDownList'
    $entries.DropDownWidth=970
    foreach($entry in $candidates){
     $prefix=if($entry.saved){L 'tagSaved'}else{L 'tagUnknown'}
     [void]$entries.Items.Add("$prefix $($entry.name) · $($entry.id)")
    }
    $entries.SelectedIndex=-1
    $exact=New-Widget $dialog Label (L 'linkPickOne') 18 162 534 36
    $confirm=New-Widget $dialog Button (L 'linkRemember') 390 208 162 36
    $confirm.Enabled=$false
    $confirm.DialogResult='OK'
    $cancel=New-Widget $dialog Button (L 'back') 265 208 108 36
    $cancel.DialogResult='Cancel'
    $dialog.CancelButton=$cancel
    $entries.Add_SelectedIndexChanged({
     $confirm.Enabled=($entries.SelectedIndex -ge 0)
     if(!$confirm.Enabled){return}
     $selected=$candidates[$entries.SelectedIndex]
     $exact.Text=(L 'linkSessionId') -f $selected.id
     $confirm.Text=if($selected.saved){L 'linkForget'}else{L 'linkRemember'}
    })
    $dialog.ResumeLayout($true)
    if($dialog.ShowDialog($choose) -ne 'OK' -or $entries.SelectedIndex -lt 0){return}
    $item=$candidates[$entries.SelectedIndex]
    $operation=if($item.saved){'forgetLocal'}else{'rememberLocal'}
    $reviewLocal.Visible=$false
    $tip.Text=(L 'rechecking')
    $choose.Refresh()
    $ans=Invoke-Bridge @{action=$operation;platform='codex';project=$chosenProject.id;session=$item.id;ticket=$item.ticket}
    $tip.Text=if($ans.saved){L 'linkRemembered'}else{L 'linkForgotten'}
    $thr.Tag.candidates=$null
    Show-Registry @{action='report'}
    $selectedProjectIndex=$proj.SelectedIndex
    $proj.SelectedIndex=-1
    $proj.SelectedIndex=$selectedProjectIndex
   }catch{$tip.Text=$_.Exception.Message}
   finally{$dialog.Dispose()}
  })
  $loadProjects={
   param($sender,$eventArgs)
   $pick.Enabled=$false
   $reviewLocal.Visible=$false
   $reload.Enabled=$false
   foreach ($box in @($thr,$proj)) { $box.Enabled=$false;$box.Items.Clear();$box.Tag=$null }
   $tip.Text=(L 'loadingProjects')
   $choose.Refresh()
   try {
    $proj.Tag=Invoke-Bridge @{action='projects';platform=$platform;force=($sender -eq $reload)}
    foreach ($pr in $proj.Tag.projects) { [void]$proj.Items.Add("$($pr.name) · $($pr.id)") }
    $proj.SelectedIndex=-1
    $proj.Enabled=($proj.Items.Count -gt 0)
    $tip.Text=$proj.Tag.hint
   } catch { $tip.Text=$_.Exception.Message }
   finally { $reload.Enabled=$true }
  }
  $choose.Add_Shown($loadProjects)
  $reload.Add_Click($loadProjects)
  $proj.Add_SelectedIndexChanged({
   $reviewLocal.Visible=$false
   $pick.Enabled=$false
   $thr.Enabled=$false
   $thr.Items.Clear()
   $thr.Tag=$null
   if ($proj.SelectedIndex -lt 0) { return }
   $tip.Text=(L 'loadingThreads')
   $choose.Refresh()
   try {
    $pidValue=$proj.Tag.projects[$proj.SelectedIndex].id
    $thr.Tag=Invoke-Bridge @{action='threads';platform=$platform;project=$pidValue}
    $options=@($thr.Tag.threads | Where-Object {$_})
    $localRows=@($thr.Tag.candidates | Where-Object {$_ -and !$_.blocked})
    $options+=$localRows
    $thr.Tag.threads=$options
    foreach ($t in $options) {
     $prefix=if(!$t.ticket){L 'tagProject'}elseif($t.saved){L 'tagSaved'}else{L 'tagConfirm'}
     [void]$thr.Items.Add("$prefix $($t.name) · $($t.id)")
    }
    $thr.SelectedIndex=-1
    $thr.Enabled=($thr.Items.Count -gt 0)
    $tip.Text=$thr.Tag.hint
    if($thr.Tag.candidates){
     $reviewLocal.Text=(L 'manageLinks')
     $reviewLocal.Visible=(@($thr.Tag.candidates | Where-Object {$_.saved -or !$_.blocked}).Count -gt 0)
     $tip.Text=if($localRows.Count){L 'localNote'}elseif($thr.Enabled){L 'localEmpty'}else{L 'localCheckOld'}
    }
   } catch { $tip.Text=$_.Exception.Message }
  })
  $thr.Add_SelectedIndexChanged({$pick.Enabled=($thr.SelectedIndex -ge 0 -and $proj.SelectedIndex -ge 0)})
  $choose.ResumeLayout($true)
  if ($choose.ShowDialog($form) -eq 'OK' -and $thr.SelectedIndex -ge 0) {
   $pr=$proj.Tag.projects[$proj.SelectedIndex]
   $t=$thr.Tag.threads[$thr.SelectedIndex]
   $message="$(L 'projectWord') $($pr.name)`n$($pr.id)`n$(L 'sessionWord') $($t.name)`n$($t.id)"
   $request=@{action='selectCodex';platform=$platform;project=$pr.id;session=$t.id;name=$t.name}
   $caption=(L 'confirmRegTitle')
   if($t.ticket){
    $caption=(L 'confirmLocalTitle')
    $message+="`n`n$(L 'confirmLocalHint')"
    $request.action='registerLocal'
    $request.ticket=$t.ticket
    $request.confirmLocal=$true
   }
   if ([Windows.Forms.MessageBox]::Show($message,$caption,'OKCancel') -eq 'OK') {
    $selection=Invoke-Bridge $request
    Show-Registry @{action='report'}
    if ($index.ContainsKey($selection.selectedId)) {
     $target.Tag=$selection.selectedId
     $target.Text=if($t.ticket){"$(L 'localPrefix') · $($pr.name) · $($t.name)"}else{"$($pr.name) · $($t.name)"}
    }
   }
  }
 } catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message,(L 'msgTitle')) }
 finally { $choose.Dispose() }
}
$left.Add_Click({Choose-Side $platformA $left})
$right.Add_Click({Choose-Side $platformB $right})
$filePanel = New-Widget $form Button (L 'filesBtn') 20 323 118 34
function Format-Size([long]$bytes) {
 if ($bytes -ge 1048576) { return ('{0:N2} MB' -f ($bytes / 1048576)) }
 if ($bytes -ge 1024) { return ('{0:N1} KB' -f ($bytes / 1024)) }
 return "$bytes B"
}
function Load-FilePanel {
 $r = Invoke-Bridge @{action='report'}
 $script:currentFilesDir = $r.filesDir
 $pairRow = $r.pairs | Where-Object { $_.id -eq $chosen.id }
 $script:allowFilesNow = if ($pairRow -and $pairRow.allowFiles -eq $false) { $false } else { $true }
 if ($script:allowFilesNow) {
  $allowStatus.Text = L 'fileAllowStatus'
  if (!$hc) { $allowStatus.ForeColor=[Drawing.ColorTranslator]::FromHtml('#14584E'); $allowStatus.BackColor=[Drawing.ColorTranslator]::FromHtml('#DDF3ED') }
  $allowBtn.Enabled = $false
  $blockBtn.Enabled = $true
  $directSendBtn.Enabled = $true
 } else {
  $allowStatus.Text = L 'fileBlockStatus'
  if (!$hc) { $allowStatus.ForeColor=[Drawing.ColorTranslator]::FromHtml('#912535'); $allowStatus.BackColor=[Drawing.ColorTranslator]::FromHtml('#FFE5E9') }
  $allowBtn.Enabled = $true
  $blockBtn.Enabled = $false
  $directSendBtn.Enabled = $false
 }
 $script:fileRows = @()
 $fileList.Items.Clear()
 $pendingFiles = @($r.requests | Where-Object { $_.pairId -eq $chosen.id })
 $sentFiles = @($r.sentFiles | Where-Object { $_.pairId -eq $chosen.id })
 foreach ($f in $pendingFiles) {
  $script:fileRows += @{kind='pending'; item=$f}
  [void]$fileList.Items.Add("$(L 'filePendingTag') $($f.name) · $($index[$f.from].name) → $($index[$f.to].name)")
 }
 foreach ($f in $sentFiles) {
  $script:fileRows += @{kind='sent'; item=$f}
  [void]$fileList.Items.Add("$(L 'fileSentTag') $($f.name) ($(Format-Size $f.bytes)) · $($index[$f.from].name) → $($index[$f.to].name)")
 }
 if ($fileList.Items.Count -gt 0) { $fileList.SelectedIndex = 0 }
 Update-FileButtons
}
function Update-FileButtons {
 if ($fileList.SelectedIndex -lt 0 -or $fileList.SelectedIndex -ge $script:fileRows.Count) {
  $rowActionBtn.Enabled = $false
  $rowActionBtn.Text = L 'fileRowDefault'
  return
 }
 $row = $script:fileRows[$fileList.SelectedIndex]
 if ($row.kind -eq 'pending') {
  $rowActionBtn.Text = L 'fileSendPickBtn'
  $rowActionBtn.Enabled = $script:allowFilesNow
 } else {
  $rowActionBtn.Text = L 'fileRowRevoke'
  $rowActionBtn.Enabled = $true
 }
}
function Assert-LocalFile([string]$path) {
 if ($path -notmatch '^[A-Za-z]:\\' -or $path.Substring(2).Contains(':')) { throw (L 'errLocalFile') }
 $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($path))
 if ($drive.DriveType -ne 'Fixed') { throw (L 'errFixedDrive') }
 $item = [IO.FileInfo]::new($path)
 if (!$item.Exists -or $item.Length -lt 1 -or $item.Length -gt 10485760) { throw (L 'errFileSize') }
 while ($null -ne $item) {
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw (L 'errReparse') }
  if ($item -is [IO.FileInfo]) { $item=$item.Directory } else { $item=$item.Parent }
 }
}
function Send-DirectFile($fromPeer,$toPeer) {
 $pick = New-Object Windows.Forms.OpenFileDialog
 $pick.Title = L 'filePickTitle'
 $pick.DereferenceLinks = $false
 $pick.Multiselect = $false
 if ($pick.ShowDialog() -ne 'OK') { $pick.Dispose(); return }
 $path=$pick.FileName
 $pick.Dispose()
 if ($path -match '\.lnk$') { throw (L 'errShortcut') }
 Assert-LocalFile $path
 $fname=[IO.Path]::GetFileName($path)
 $info=[IO.FileInfo]::new($path)
 $question=(L 'fileConfirmBody') -f $fromPeer.name, $toPeer.name, $fname, (Format-Size $info.Length)
 if ([Windows.Forms.MessageBox]::Show($question,(L 'fileConfirmTitle'),'YesNo','Question','Button1') -ne 'Yes') { return }
 $bytes=[IO.File]::ReadAllBytes($path)
 $body=@{
  action='directSend';pairId=$chosen.id;from=$fromPeer.id;to=$toPeer.id
  name=$fname;mode='manual';data=[Convert]::ToBase64String($bytes)
 }
 $null=Invoke-Bridge $body
}
function Send-Selection($f) {
 $pick = New-Object Windows.Forms.OpenFileDialog
 $pick.Title = (L 'filePickExact') -f $f.name
 $pick.DereferenceLinks = $false
 $pick.Multiselect = $false
 if ($pick.ShowDialog() -ne 'OK') { $pick.Dispose(); return }
 $path=$pick.FileName
 $pick.Dispose()
 if ([IO.Path]::GetFileName($path) -cne $f.name -or $path -match '\.lnk$') { throw (L 'errNameMatch') }
 Assert-LocalFile $path
 $question=(L 'fileConfirmExact') -f $index[$f.from].name, $index[$f.to].name, $path
 if ([Windows.Forms.MessageBox]::Show($question,(L 'fileConfirmTitle'),'YesNo','Question','Button1') -ne 'Yes') { return }
 if (!('AiwHandle' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using System.Text;
public static class AiwHandle {
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
 public static extern uint GetFinalPathNameByHandle(SafeFileHandle h, StringBuilder path, uint size, uint flags);
}
'@
 }
 Assert-LocalFile $path
 $stream=[IO.File]::Open($path,'Open','Read','Read')
 try {
  $actual=[Text.StringBuilder]::new(32768)
  $n=[AiwHandle]::GetFinalPathNameByHandle($stream.SafeFileHandle,$actual,32768,0)
  if ($n -eq 0 -or $n -ge 32768 -or $actual.ToString() -cne ('\\?\'+$path)) { throw (L 'errRealPath') }
  Assert-LocalFile $path
  $body=@{action='permit';id=$f.id;pairId=$f.pairId;from=$f.from;to=$f.to;name=$f.name;mode='manual';bytes=$stream.Length}
  $ok=Invoke-Bridge $body
  if (!$ok.ticket) { throw (L 'errNoTicket') }
  $buffer=[byte[]]::new([int]$stream.Length)
  $pos=0
  while ($pos -lt $buffer.Length) {
   $read=$stream.Read($buffer,$pos,($buffer.Length-$pos))
   if (!$read) { throw (L 'errReadAbort') }
   $pos+=$read
  }
  $body.action='commit'
  $body.ticket=$ok.ticket
  $body.data=[Convert]::ToBase64String($buffer)
  $null=Invoke-Bridge $body
 } finally { $stream.Dispose() }
}
$filePanel.Add_Click({
 if ($active.SelectedIndex -lt 0) { $note.Text=(L 'selectPairFirst');return }
 $chosen=$reg.pairs[$active.SelectedIndex]
 $win=New-Object Windows.Forms.Form
 $win.Text=(L 'fileWinTitle')
 $win.Font=$form.Font
 $win.StartPosition='CenterParent'
 $win.FormBorderStyle='FixedDialog'
 $win.ClientSize=[Drawing.Size]::new(580,350)
 Style-Dialog $win
 $peerA=$index[$chosen.a]
 $peerB=$index[$chosen.b]
 $allowStatus=New-Widget $win Label '' 14 14 270 34
 $allowBtn=New-Widget $win Button (L 'fileAllowBtn') 296 14 132 34
 $blockBtn=New-Widget $win Button (L 'fileBlockBtn') 436 14 130 34
 Paint-Action $allowBtn
 $null=New-Widget $win Label (L 'fileHint') 14 54 552 24
 $null=New-Widget $win Label (L 'fileDirectLabel') 14 86 220 24
 $dirBox=New-Widget $win ComboBox '' 14 114 402 30
 $dirBox.DropDownStyle='DropDownList'
 [void]$dirBox.Items.Add("$($peerA.name) → $($peerB.name)")
 [void]$dirBox.Items.Add("$($peerB.name) → $($peerA.name)")
 $dirBox.SelectedIndex=0
 $directSendBtn=New-Widget $win Button (L 'fileSendPickBtn') 426 110 140 34
 Paint-Action $directSendBtn
 $null=New-Widget $win Label (L 'fileListLabel') 14 156 360 24
 $fileList=New-Widget $win ListBox '' 14 184 552 108
 $fileList.HorizontalScrollbar=$true
 $refresh=New-Widget $win Button (L 'refresh') 14 302 120 34
 $openDir=New-Widget $win Button (L 'fileOpenDir') 146 302 150 34
 $rowActionBtn=New-Widget $win Button (L 'fileRowDefault') 426 302 140 34
 $allowBtn.Add_Click({
  try { $null=Invoke-Bridge @{action='setAllowFiles';id=$chosen.id;allowFiles=$true}; Load-FilePanel }
  catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) }
 })
 $blockBtn.Add_Click({
  try { $null=Invoke-Bridge @{action='setAllowFiles';id=$chosen.id;allowFiles=$false}; Load-FilePanel }
  catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) }
 })
 $directSendBtn.Add_Click({
  try {
   $fromP=if($dirBox.SelectedIndex -eq 0){$peerA}else{$peerB}
   $toP=if($dirBox.SelectedIndex -eq 0){$peerB}else{$peerA}
   Send-DirectFile $fromP $toP
   Load-FilePanel
  } catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) }
 })
 $openDir.Add_Click({
  try {
   if ($script:currentFilesDir) {
    if (!(Test-Path $script:currentFilesDir)) { [void][IO.Directory]::CreateDirectory($script:currentFilesDir) }
    Start-Process explorer.exe -ArgumentList $script:currentFilesDir
   }
  } catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) }
 })
 $refresh.Add_Click({ try { Load-FilePanel } catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) } })
 $fileList.Add_SelectedIndexChanged({ Update-FileButtons })
 $rowActionBtn.Add_Click({
  if ($fileList.SelectedIndex -lt 0 -or $fileList.SelectedIndex -ge $script:fileRows.Count) { return }
  $row = $script:fileRows[$fileList.SelectedIndex]
  try {
   if ($row.kind -eq 'pending') { Send-Selection $row.item }
   else { $null=Invoke-Bridge @{action='deleteFile';id=$row.item.id;pairId=$chosen.id} }
   Load-FilePanel
  } catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) }
 })
 try { Load-FilePanel; [void]$win.ShowDialog($form) }
 catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) }
 finally { $win.Dispose() }
})
$testBtn=New-Widget $form Button (L 'testBtn') 148 323 118 34
$toggleBtn=New-Widget $form Button (L 'pauseBtn') 276 323 118 34
$statusText=New-Widget $form Label (L 'statusSelectPair') 20 279 510 32
function Set-Status([string]$value) {
 if ($value -eq '暂无提问' -or $value -eq 'No messages yet') { $value = L 'statusPairedEmpty' }
 if ($script:lastStatusText -ceq $value) { return }
 $script:lastStatusText = $value
 $statusText.Text="  $value"
 if ($hc) { return }
 $ink='#14584E';$bg='#DDF3ED'
 if ($value -match '暂停|未配对|请选择|Paused|Unpaired|Select') { $ink='#384B5C';$bg='#E4EAF0' }
 elseif ($value -match '等待|Waiting') { $ink='#754200';$bg='#FFF0CD' }
 elseif ($value -notmatch '已回复|已配对|暂无提问|Replied|Paired|No messages') { $ink='#912535';$bg='#FFE5E9' }
 $statusText.ForeColor=[Drawing.ColorTranslator]::FromHtml($ink)
 $statusText.BackColor=[Drawing.ColorTranslator]::FromHtml($bg)
}
function Show-Selection {
 if ($active.SelectedIndex -lt 0) {
  $toggleBtn.Text = L 'pauseBtn'
  Set-Status (L 'statusSelectPair')
  return
 }
 $cur=$reg.pairs[$active.SelectedIndex]
 $toggleBtn.Text=if ($cur.paused) { L 'resumeBtn' } else { L 'pauseBtn' }
 Set-Status $cur.summary
}
$active.Add_SelectedIndexChanged({Show-Selection})
$testBtn.Add_Click({
 if ($active.SelectedIndex -lt 0) { return }
 $cur=$reg.pairs[$active.SelectedIndex]
 try {
  $answer=Invoke-Bridge @{action='probe';id=$cur.id}
  $lines=foreach ($entry in $answer.results) { "$(Get-Title $entry)`n$($entry.result)" }
  [void][Windows.Forms.MessageBox]::Show(($lines -join "`n`n"),(L 'probeTitle'))
 } catch { [void][Windows.Forms.MessageBox]::Show($_.Exception.Message) }
})
$toggleBtn.Add_Click({
 if ($active.SelectedIndex -lt 0) { return }
 $cur=$reg.pairs[$active.SelectedIndex]
 if ($cur.paused) { Show-Registry @{action='resume';id=$cur.id};return }
 if ([Windows.Forms.MessageBox]::Show((L 'confirmPauseBody'),(L 'confirmPauseTitle'),'YesNo','Question','Button2') -eq 'Yes') {
  Show-Registry @{action='pause';id=$cur.id}
 }
})
$poll=New-Object Windows.Forms.Timer
$poll.Interval=3000
$poll.Add_Tick({
 if (!$form.Visible -or !$form.Enabled -or $active.SelectedIndex -lt 0) { return }
 try {
  $cur=$reg.pairs[$active.SelectedIndex]
  $current=Invoke-Bridge @{action='summary'}
  $row=$current.pairs | Where-Object { $_.id -eq $cur.id }
  if ($row) { Set-Status $row.summary }
 } catch { Set-Status (L 'statusOffline') }
})
$form.ResumeLayout($true)
$poll.Start()
Show-Registry @{action='report'}
$form.Add_Load({ try { $cw=[AIW.NativeWin]::GetConsoleWindow(); if ($cw -ne [IntPtr]::Zero) { [void][AIW.NativeWin]::ShowWindow($cw, 0) } } catch {}; $form.Activate() })
[void]$form.ShowDialog()
$poll.Dispose()
$form.Dispose()
