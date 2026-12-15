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
    $prompt = $inputEvent.lastUserInput
    if ($Provider -eq 'grok') {
        $name = $name -replace '_', ''
        $session = $inputEvent.sessionId
        $generation = $inputEvent.promptId
        if (!$session) { $session = $env:GROK_SESSION_ID }
        $prompt = $inputEvent.prompt
    }
    if ($Provider -eq 'cursor') {
        $name = $inputEvent.hook_event_name
        $session = $inputEvent.conversation_id
        if (!$session) { $session = $inputEvent.session_id }
        $generation = $inputEvent.generation_id
        $prompt = $inputEvent.prompt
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
    $record = @{
        version = 2
        session = $session
        phase = $phase
        at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        generation = ShortText $generation 256
    }
    if ($phase -eq 'start' -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'save-prompts.enabled') -PathType Leaf)) {
        $text = ShortText $prompt 400
        if ($text) { $record.prompt = $text }
    }
    $line = $record | ConvertTo-Json -Compress
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $key = [BitConverter]::ToString($hash.ComputeHash($utf8.GetBytes($session))).Replace('-', '') }
    finally { $hash.Dispose() }
    $directory = Join-Path $PSScriptRoot $Provider
    [void][IO.Directory]::CreateDirectory($directory)
    $file = Join-Path $directory "$key.v2.jsonl"
    for ($attempt = 0; $attempt -lt 4; $attempt++) {
        try {
            [IO.File]::AppendAllText($file, "$line`n", $utf8)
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
