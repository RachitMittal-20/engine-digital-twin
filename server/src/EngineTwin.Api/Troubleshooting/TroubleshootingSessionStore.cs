using System.Collections.Concurrent;
using EngineTwin.Core.Troubleshooting;

namespace EngineTwin.Api.Troubleshooting;

/// <summary>One stored session: the Core session plus what the Api knows about it.</summary>
/// <param name="Id">Opaque id handed to the client.</param>
/// <param name="EngineId">The engine the walk is about.</param>
/// <param name="Created">When it started (from the injected clock).</param>
/// <param name="Session">The latest state; replaced on every answer.</param>
public sealed record StoredSession(string Id, int EngineId, DateTimeOffset Created, TroubleshootingSession Session);

/// <summary>
/// In-memory troubleshooting sessions (ADR-0022). A session is small (a few steps and a frozen set of z-scores), is
/// only useful while someone is working through it, and has nothing to recover after a restart, so it lives in a
/// dictionary: no database, no cookie. Expired sessions are swept whenever a new one starts, and the store never holds
/// more than <see cref="MaxSessions"/> (the oldest go first), so a client that starts sessions in a loop cannot grow memory.
///
/// The id is a random GUID. That is not security (the API has no accounts and sessions hold no secrets), it just stops
/// two technicians from landing on each other's session by guessing a counter. Thread-safe: every answer replaces the
/// stored session under that session's own lock. Registered as a singleton by Program.cs; used by TroubleshootEndpoints.
/// </summary>
public sealed class TroubleshootingSessionStore(TimeProvider time)
{
    /// <summary>Upper bound on stored sessions.</summary>
    public const int MaxSessions = 500;

    /// <summary>How long a session lives after it was last touched.</summary>
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(2);

    private sealed class Entry(StoredSession stored, DateTimeOffset touched)
    {
        public StoredSession Stored { get; set; } = stored;
        public DateTimeOffset Touched { get; set; } = touched;
    }

    private readonly ConcurrentDictionary<string, Entry> _sessions = new(StringComparer.Ordinal);

    /// <summary>Number of sessions held right now.</summary>
    public int Count => _sessions.Count;

    /// <summary>Stores a new session under a fresh id and returns it. Sweeps expired and surplus sessions first.</summary>
    public StoredSession Add(int engineId, TroubleshootingSession session)
    {
        var now = time.GetUtcNow();
        Sweep(now);

        var stored = new StoredSession(Guid.NewGuid().ToString("N"), engineId, now, session);
        _sessions[stored.Id] = new Entry(stored, now);
        return stored;
    }

    /// <summary>The stored session, or null when the id is unknown or the session has expired.</summary>
    public StoredSession? Get(string id)
    {
        if (!_sessions.TryGetValue(id, out var entry))
            return null;
        lock (entry)
        {
            if (time.GetUtcNow() - entry.Touched > Lifetime)
            {
                _sessions.TryRemove(id, out _);
                return null;
            }
            return entry.Stored;
        }
    }

    /// <summary>
    /// Applies <paramref name="advance"/> to the current session of <paramref name="id"/> under its lock, so two answers
    /// to the same session cannot interleave. <paramref name="advance"/> may throw (a stale answer); the stored session is
    /// then unchanged. Returns null when the id is unknown or expired.
    /// </summary>
    public StoredSession? Update(string id, Func<TroubleshootingSession, TroubleshootingSession> advance)
    {
        if (!_sessions.TryGetValue(id, out var entry))
            return null;
        lock (entry)
        {
            var now = time.GetUtcNow();
            if (now - entry.Touched > Lifetime)
            {
                _sessions.TryRemove(id, out _);
                return null;
            }

            entry.Stored = entry.Stored with { Session = advance(entry.Stored.Session) };
            entry.Touched = now;
            return entry.Stored;
        }
    }

    // Removes expired sessions, then the oldest ones until there is room for one more.
    private void Sweep(DateTimeOffset now)
    {
        foreach (var (id, entry) in _sessions)
        {
            if (now - entry.Touched > Lifetime)
                _sessions.TryRemove(id, out _);
        }

        while (_sessions.Count >= MaxSessions)
        {
            var oldest = _sessions.MinBy(kv => kv.Value.Touched);
            if (oldest.Key is null || !_sessions.TryRemove(oldest.Key, out _))
                break;
        }
    }
}
