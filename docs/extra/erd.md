**Status:** Built

# Entity-Relationship Diagram (ERD)

There are **no SQL foreign keys** in this project. Today `server/data/` holds one SQLite table (`logs`) plus six JSON/JSONL files and in-memory maps (`sessions`, `controlOwner`). The diagram below shows the real logical links between them.

```mermaid
erDiagram
    USERS_JSON ||--o{ SESSIONS_MEM : "authenticates"
    SESSIONS_MEM ||--o| CONTROL_OWNER_MEM : "holds lock (tokenHash + tabId)"
    USERS_JSON ||--o{ MODE_HISTORY_JSON : "username triggers"
    USERS_JSON ||--o{ ALERTS_JSON : "acks or resolves"
    USERS_JSON ||--o{ SETTINGS_JSON : "updatedBy"
    USERS_JSON ||--o{ EMERGENCY_STATE_JSON : "triggers or resets"
    USERS_JSON ||--o{ AUDIT_JSONL : "audited actor"
    AUDIT_JSONL ||--o{ LOGS_SQLITE : "mirrored into"
    LOGS_SQLITE }o--|| ROVER_LINK_SESSION : "grouped by session_id"

    USERS_JSON {
        string id
        string username
        string role
        string passwordHash
        string createdAt
        string passwordChangedAt
        boolean disabled
    }

    SESSIONS_MEM {
        string tokenHash
        string userId
        string username
        string role
        number createdAt
        number lastActivityAt
    }

    CONTROL_OWNER_MEM {
        string tokenHash
        string tabId
        string username
        string role
        number acquiredAt
    }

    LOGS_SQLITE {
        integer id PK
        string timestamp_utc
        integer epoch_ms
        string category
        string part
        string source
        string level
        string description
        string session_id
    }

    ALERTS_JSON {
        string id
        string title
        string level
        string category
        string code
        string description
        string source
        string status
    }

    MODE_HISTORY_JSON {
        string id
        string timestamp
        string username
        string role
        string fromMode
        string toMode
        string status
        string errorCode
    }

    EMERGENCY_STATE_JSON {
        boolean estopLatched
        string status
        string triggeredBy
        string reason
        string lastResetBy
    }

    SETTINGS_JSON {
        number battery_lowVoltageV
        number battery_criticalVoltageV
        integer motors_maxSpeedLimitPct
        number motors_calibrationFactor
        integer logs_retentionDays
    }

    AUDIT_JSONL {
        string timestamp
        string event
        string username
        string role
        string channel
        string action
        string reason
        string ip
    }
```

See [08-database-schema.md](../core/08-database-schema.md) for column types, indexes, and retention rules.
