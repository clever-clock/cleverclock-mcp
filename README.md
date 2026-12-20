> This repository mirrors the package's source from Clever Clock's main repository, where it is
> developed and tested. It is updated automatically.

# cleverclock-mcp

[Clever Clock](https://cleverclock.dev)'s MCP server for assistants that can only start local
(stdio) MCP servers. It forwards every message to the remote server at
`https://mcp.cleverclock.dev/mcp`, so the tools are always the current ones:

- `get_current_time`: the time now (or at an instant) anywhere, with daylight saving, the next
  clock change and, optionally, sunrise and sunset
- `convert_time`: a local time in one place, at other places
- `find_working_hours_overlap`: when people in several places are all at work
- `get_time_zone`: a zone's offsets, aliases and clock changes
- `search_places`: cities and airports by name
- `list_holidays`: public holidays by country and region

Places are free text: `Portland, Maine`, `JFK`, `Europe/Oslo`, `PST`, `UTC+3`, `59.9,10.75` or an
IP address.

If your client supports remote (HTTP) MCP servers, connect to `https://mcp.cleverclock.dev/mcp`
directly instead; see https://cleverclock.dev/docs/mcp.

## Setup

```json
{
  "mcpServers": {
    "clever-clock": {
      "command": "npx",
      "args": ["-y", "cleverclock-mcp"],
      "env": { "CLEVER_CLOCK_API_KEY": "cc_live_…" }
    }
  }
}
```

The API key is optional. Without one, tool calls share the keyless limit of 60 a minute and 2,000
a day per IP address with the API. With one, they count against your plan's monthly quota.

| Variable               | Meaning                                                         |
| ---------------------- | --------------------------------------------------------------- |
| `CLEVER_CLOCK_API_KEY` | API key (`cc_live_…`), sent as `Authorization: Bearer`          |
| `CLEVER_CLOCK_MCP_URL` | Server to forward to; default `https://mcp.cleverclock.dev/mcp` |

Needs Node.js 18 or later. No dependencies.
