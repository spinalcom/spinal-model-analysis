<!-- Generated from the module by scripts/build-skill-reference.cjs (npm run build). Do not edit. -->
# Mail & network (COMMUNICATION)

Send a mail, call an external service, check that a machine answers.

## CURL_REQUEST

cURL Request · French label in the builder: « Requête cURL »

`CURL_REQUEST(curl?: string) → string`

Parses a curl command and performs the HTTP request, returning the response body as a string (JSON responses are stringified so they can be fed to GET_PROPERTY / PARSE_NUMBER). The curl command comes from the wired input if present, otherwise from the "curl" parameter. Supports -X, -H, -d/--data*, --json, -u, -G, -b, -A, -e. Throws on network errors and non-2xx responses (the status and body are included in the error).

Inputs, in this order:
1. `curl` (string, optional) — Optional curl command string. Overrides the "curl" parameter when wired (e.g. a curl template stored on a node).

Parameters:
- `curl` (string, optional) — The curl command to parse and execute (used when no curl input is wired).
- `timeoutMs` (number, optional, default 30000) — Request timeout in milliseconds (default 30000).

In a replay: a GET or HEAD runs (today's answer, unless the URL holds the run's time); any other method is not run.

## SEND_MAIL

Send Mail · French label in the builder: « Envoyer un mail »

`SEND_MAIL(to: string | string[], ...values?: any) → any`

Sends an email from the organ's mail account — the company no-reply address, configured on the organ, never in the analytic. Wire the recipient(s) first (one address, a list separated by "," or ";", or a list of addresses — e.g. read from a ticket), then any values to insert: {0} in "subject" or "body" is replaced by the second wired input, {1} by the third, and so on. With "format" html the body is sent as HTML and inserted values are escaped. Running an analytic from the builder sends real mails: set "dryRun" to build the mail without sending it. Returns { sent, to, subject, messageId }.

Inputs, in this order:
1. `to` (string | string[]) — Recipient address(es): one address, a list separated by "," or ";", or a list of addresses.
2. `values` (any, optional, one or more) — Values for the {0}, {1}, … placeholders of subject and body, in wiring order (after the recipient).

Parameters:
- `subject` (string, required) — Subject template, e.g. "Ticket {0}: new step".
- `body` (string, required) — Body template, e.g. "Your ticket {0} moved to step {1}."
- `format` (string, optional, one of "text", "html", default "text") — "text" (default) or "html".
- `cc` (string, optional) — Optional CC address(es), separated by "," or ";".
- `bcc` (string, optional) — Optional BCC address(es), separated by "," or ";".
- `dryRun` (boolean, optional, default false) — Build the mail without sending it (default false) — returns what would be sent.

In a replay: not run — it acts outside (mail, HTTP call, ticket, network check).

## PING

Ping · French label in the builder: « Ping »

`PING(host?: string) → boolean`

Checks that a machine answers on the network, seen from the machine the analytic runs on (the analysis organ): returns true if it answers, false if not. An unreachable host is a result, not an error, so an IF can turn it into an alert (e.g. SEND_MAIL). Without "port", an ICMP ping (the organ's machine needs the ping command); with a port, a TCP connection to that port (e.g. 22, 443 or 502) — for hosts or VPNs that block ping. Each attempt waits up to "timeoutMs"; the host counts as unreachable only when every attempt fails, so one lost packet does not raise an alert. The block fails only when the check cannot be made: no host, a bad port, or a ping command that does not work.

Inputs, in this order:
1. `host` (string, optional) — Optional dynamic host; when wired, it overrides the "host" parameter.

Parameters:
- `host` (string, optional) — IP address or host name to check, e.g. "10.8.0.1" (unless the host input is wired).
- `port` (number, optional) — TCP port to connect to, e.g. 443. Leave empty for an ICMP ping.
- `timeoutMs` (number, optional, default 5000) — How long each attempt waits for an answer, in milliseconds (default 5000; whole seconds for a ping).
- `attempts` (number, optional, default 3) — Attempts before the host counts as unreachable (default 3, at most 10).

In a replay: not run — it acts outside (mail, HTTP call, ticket, network check).

## SEND_WEBHOOK

Send webhook · French label in the builder: « Envoyer un webhook »

`SEND_WEBHOOK(...values?: any) → object`

Sends a notification to a webhook: a chat channel (Teams, Slack, Mattermost, Google Chat — "format" text sends { "text": message }) or any service taking JSON ("format" json). {0} in "message" is replaced by the first wired input, {1} by the second, and so on; in json, each value is written as JSON (text in quotes), and without "message" the first input is the body. POST by default. The webhook URL usually holds its secret: it is kept in the analytic, readable by whoever can open it. Fails on a network error or an answer other than 2xx. Put it behind ALERT_DEBOUNCE so it does not post at every run; set "dryRun" to build the request without sending it. Returns { sent, status, response }.

Inputs, in this order:
1. `values` (any, optional, one or more) — Values for {0}, {1}, … in the message, in wiring order — or, in json without a message, the body.

Parameters:
- `url` (string, required) — The webhook's URL (https://…), given by the chat or the service.
- `format` (string, optional, one of "text", "json", default "text") — "text" (default): { "text": message }, for chats. "json": the message is a JSON template, or the first input is the body.
- `message` (string, optional) — The message, e.g. "Surchauffe dans {0} : {1} °C". In json, a JSON template: {"room": {0}, "value": {1}}.
- `textField` (string, optional, default "text") — In text, the field holding the message (default "text"; "content" for Discord).
- `method` (string, optional, one of "POST", "PUT", default "POST") — POST (default) or PUT.
- `headers` (string, optional) — Extra headers, one "Name: value" per line (e.g. an Authorization the service asks for).
- `timeoutMs` (number, optional, default 10000) — How long to wait for the answer, in milliseconds (default 10000).
- `dryRun` (boolean, optional, default false) — Build the request without sending it (default false) — returns what would be sent.

In a replay: not run — it acts outside (mail, HTTP call, ticket, network check).
