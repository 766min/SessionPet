param(
    [ValidateSet('grok', 'gemini', 'cursor')][string]$Provider,
    [string]$Event
)

$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)

function ShortText($Value, [int]$Limit) {
    if ($Value -is [string]) {
        $Value = $Value.Trim()
        $Value.Substring(0, [Math]::Min($Limit, $Value.Length))
    }
}

try {
    if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot "$Provider.enabled"))) { return }
    # The Grok terminal also imports .cursor/hooks.json. Its own hook handles those events.
    if ($Provider -eq 'cursor' -and $env:GROK_HOOK_EVENT) { return }
    [Console]::InputEncoding = $utf8
    $inputEvent = [Console]::In.ReadToEnd() | ConvertFrom-Json
    if ($inputEvent.parent_agent_id -or $inputEvent.subagentType -or $inputEvent.subagent_type -or $inputEvent.parentSessionId) { return }
    $name = $inputEvent.hookEventName
    $session = $inputEvent.conversationId
    $generation = $null
    $folder = $inputEvent.cwd
    $prompt = $inputEvent.lastUserInput
    $model = $inputEvent.modelName
    $tool = $inputEvent.toolName
    if ($Provider -eq 'gemini') { $tool = $inputEvent.toolCall.name }
    if ($Provider -eq 'grok') {
        $name = $name -replace '_', ''
        $session = $inputEvent.sessionId
        $generation = $inputEvent.promptId
        if (!$session) { $session = $env:GROK_SESSION_ID }
        if (!$folder) { $folder = $inputEvent.workspaceRoot }
        $prompt = $inputEvent.prompt
        $model = $inputEvent.model
    }
    if ($Provider -eq 'cursor') {
        $name = $inputEvent.hook_event_name
        $session = $inputEvent.conversation_id
        if (!$session) { $session = $inputEvent.session_id }
        $generation = $inputEvent.generation_id
        $folder = @($inputEvent.workspace_roots)[0]
        if (!$folder) { $folder = $inputEvent.cwd }
        $prompt = $inputEvent.prompt
        $model = $inputEvent.model
        $tool = $inputEvent.tool_name
    }
    if ($session -isnot [string] -or !$session.Trim() -or $session.Length -gt 256) { return }
    $phase = switch -Regex ($name) {
        '^(beforeSubmitPrompt|UserPromptSubmit|PreInvocation)$' { 'start'; break }
        '^(Stop|StopCancelled|StopFailure|SessionEnd)$' { 'stop'; break }
        '^(PostToolUse|PostToolUseFailure|PermissionDenied)$' { 'activity'; break }
        '^Notification$' {
            if ($Provider -eq 'grok' -and $inputEvent.notificationType -eq 'permission_prompt') { 'waiting' }
            if ($Provider -eq 'grok' -and $inputEvent.notificationType -eq 'idle_prompt') { 'stop' }
            break
        }
    }
    if ($name -ine $Event -or !$phase) { return }
    if ($Provider -eq 'gemini' -and $phase -eq 'stop' -and $inputEvent.fullyIdle -eq $false) { $phase = 'activity' }
    if ($phase -ne 'start') { $prompt = $null }
    $record = @{
        session = $session
        phase = $phase
        at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        generation = ShortText $generation 256
        cwd = ShortText $folder 1024
        prompt = ShortText $prompt 400
        model = ShortText $model 120
        activity = ShortText $tool 100
    } | ConvertTo-Json -Compress
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $key = [BitConverter]::ToString($hash.ComputeHash($utf8.GetBytes($session))).Replace('-', '') }
    finally { $hash.Dispose() }
    $directory = Join-Path $PSScriptRoot $Provider
    [void][IO.Directory]::CreateDirectory($directory)
    $file = Join-Path $directory "$key.jsonl"
    for ($attempt = 0; $attempt -lt 4; $attempt++) {
        try {
            [IO.File]::AppendAllText($file, "$record`n", $utf8)
            break
        } catch [IO.IOException] {
            if ($attempt -eq 3) { throw }
            Start-Sleep -Milliseconds 25
        }
    }
} catch {
    # Tracking must not interrupt an agent turn if the collector cannot write.
} finally {
    if ($Provider -eq 'cursor' -and $Event -eq 'beforeSubmitPrompt') { [Console]::WriteLine('{"continue":true}') }
    elseif ($Provider -eq 'gemini' -and $Event -eq 'Stop') { [Console]::WriteLine('{"decision":"stop"}') }
    else { [Console]::WriteLine('{}') }
}
