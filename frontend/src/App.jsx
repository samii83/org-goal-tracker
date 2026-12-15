import { useCallback, useEffect, useMemo, useState } from "react";

const api = async (path, { token, ...options } = {}) => {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
};

const dateLabel = (value) => new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString(
  undefined,
  { month: "short", day: "numeric", year: "numeric" },
);

function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { user, token } = await api(`/auth/${mode === "register" ? "register" : "login"}`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      onAuthenticated(user, token);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="brand-mark">O</div>
        <p className="eyebrow">PEOPLE · PURPOSE · PROGRESS</p>
        <h1>{mode === "login" ? "Good goals start here." : "Make room to grow."}</h1>
        <p className="muted">{mode === "login" ? "Sign in to your organization workspace." : "Create an employee account to get started."}</p>
        <form className="stack-form" onSubmit={submit}>
          {mode === "register" && (
            <label>Full name<input required minLength="2" maxLength="120" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          )}
          <label>Work email<input required type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label>Password<input required type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "register" ? 12 : 1} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button primary wide" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
        </form>
        <p className="auth-switch">
          {mode === "login" ? "New to the workspace?" : "Already have an account?"}{" "}
          <button type="button" className="text-button" onClick={() => { setError(""); setMode(mode === "login" ? "register" : "login"); }}>
            {mode === "login" ? "Create an account" : "Sign in"}
          </button>
        </p>
      </section>
    </main>
  );
}

function GoalForm({ initial, onSave, onCancel }) {
  const [fields, setFields] = useState(initial || { title: "", description: "", target_date: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await onSave(fields);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="goal-form" onSubmit={submit}>
      <label>Goal title<input required minLength="3" maxLength="180" value={fields.title} onChange={(e) => setFields({ ...fields, title: e.target.value })} placeholder="What outcome will you achieve?" /></label>
      <label>Description<textarea required maxLength="5000" rows="3" value={fields.description} onChange={(e) => setFields({ ...fields, description: e.target.value })} placeholder="Describe the impact and how you'll measure it." /></label>
      <label>Target date<input required type="date" value={fields.target_date?.slice(0, 10) || ""} onChange={(e) => setFields({ ...fields, target_date: e.target.value })} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><button className="button primary" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Add goal"}</button><button type="button" className="button quiet" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function GoalCard({ goal, token, user, onRefresh }) {
  const [history, setHistory] = useState(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const [progress, setProgress] = useState(goal.progress);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const ownerIsUser = Number(goal.owner_id) === Number(user.id);
  const canReview = goal.status === "pending"
    && (user.role === "admin" || (user.role === "manager" && Number(goal.manager_id) === Number(user.id)));
  const canEdit = ownerIsUser && goal.status !== "pending";
  const canEditDetails = canEdit && ["draft", "rejected"].includes(goal.status);
  const canDelete = ownerIsUser || user.role === "admin";

  async function update(data) {
    await api(`/goals/${goal.id}`, { token, method: "PATCH", body: JSON.stringify(data) });
    await onRefresh();
  }
  async function saveProgress() {
    setError("");
    try {
      await update({ progress });
    } catch (requestError) {
      setError(requestError.message);
    }
  }
  async function submitForApproval() {
    setError("");
    try {
      await api(`/goals/${goal.id}/submit`, { token, method: "POST" });
      await onRefresh();
    } catch (requestError) {
      setError(requestError.message);
    }
  }
  async function review(decision) {
    setError("");
    try {
      await api(`/goals/${goal.id}/review`, { token, method: "POST", body: JSON.stringify({ decision, comments: reviewComment }) });
      setReviewComment("");
      await onRefresh();
    } catch (requestError) {
      setError(requestError.message);
    }
  }
  async function toggleHistory() {
    if (history) {
      setHistory(null);
      return;
    }
    setLoadingHistory(true);
    setError("");
    try {
      const result = await api(`/goals/${goal.id}`, { token });
      setHistory(result.approval_records);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoadingHistory(false);
    }
  }
  async function remove() {
    if (!window.confirm(`Delete "${goal.title}"? This also deletes its approval history.`)) return;
    try {
      await api(`/goals/${goal.id}`, { token, method: "DELETE" });
      await onRefresh();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (editing) {
    return <article className="goal-card"><GoalForm initial={goal} onSave={async (fields) => { await update(fields); setEditing(false); }} onCancel={() => setEditing(false)} /></article>;
  }
  return (
    <article className="goal-card">
      <div className="goal-topline">
        <span className={`status status-${goal.status}`}>{goal.status}</span>
        <span className="target-date">Due {dateLabel(goal.target_date)}</span>
      </div>
      <h3>{goal.title}</h3>
      <p className="goal-description">{goal.description}</p>
      {(user.role !== "employee" || !ownerIsUser) && <p className="owner-line">Owned by {goal.owner_name}</p>}
      <div className="progress-heading"><span>Progress</span><strong>{goal.progress}%</strong></div>
      <div className="progress-track"><div className="progress-fill" style={{ width: `${goal.progress}%` }} /></div>
      {canEdit && <div className="progress-input"><label htmlFor={`progress-${goal.id}`}>Update progress</label><input id={`progress-${goal.id}`} type="range" min="0" max="100" step="5" value={progress} onChange={(e) => setProgress(Number(e.target.value))} /><button className="button small quiet" disabled={progress === goal.progress} onClick={saveProgress}>Save</button></div>}
      {canReview && <div className="review-box"><label>Review note<input value={reviewComment} maxLength="1000" onChange={(e) => setReviewComment(e.target.value)} placeholder="Required if you reject" /></label><div className="button-row"><button className="button primary" onClick={() => review("approved")}>Approve</button><button className="button danger-outline" onClick={() => review("rejected")}>Request changes</button></div></div>}
      <div className="goal-actions">
        {canEditDetails && <button className="button small quiet" onClick={() => setEditing(true)}>Edit</button>}
        {ownerIsUser && ["draft", "rejected"].includes(goal.status) && <button className="button small primary" onClick={submitForApproval}>Submit for approval</button>}
        {canDelete && goal.status !== "pending" && <button className="button small quiet danger-text" onClick={remove}>Delete</button>}
        <button className="button small quiet" onClick={toggleHistory}>{loadingHistory ? "Loading…" : history ? "Hide history" : "Approval history"}</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {history && <div className="history-list">{history.length === 0 ? <p className="muted">No approval activity yet.</p> : history.map((entry) => <div className="history-item" key={entry.id}><span className={`history-dot dot-${entry.action}`} /><div><strong>{entry.action}</strong><span>{entry.actor_name} · {new Date(entry.created_at).toLocaleString()}</span>{entry.comments && <p>{entry.comments}</p>}</div></div>)}</div>}
    </article>
  );
}

function TeamPanel({ token, users, onRefresh, isAdmin, userId }) {
  const [error, setError] = useState("");
  async function updateUser(id, data) {
    setError("");
    try {
      await api(`/users/${id}`, { token, method: "PATCH", body: JSON.stringify(data) });
      await onRefresh();
    } catch (requestError) {
      setError(requestError.message);
    }
  }
  return (
    <section className="team-panel">
      <div className="section-heading"><div><p className="eyebrow">PEOPLE</p><h2>{users.every((item) => item.role === "employee") ? "Your direct reports" : "Organization members"}</h2></div><span className="count-pill">{users.length}</span></div>
      {error && <p className="form-error">{error}</p>}
      {users.length === 0 ? <p className="empty-note">No team members to show yet.</p> : users.map((member) => (
        <div className="team-row" key={member.id}>
          <div className="avatar">{member.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</div>
          <div className="member-info"><strong>{member.name}</strong><span>{member.email}</span></div>
          <span className={`role-label role-${member.role}`}>{member.role}</span>
          {isAdmin && Number(member.id) !== Number(userId) && <div className="admin-selects"><select aria-label={`Role for ${member.name}`} value={member.role} onChange={(e) => updateUser(member.id, { role: e.target.value, manager_id: e.target.value === "manager" ? null : member.manager_id })}><option value="employee">Employee</option><option value="manager">Manager</option></select>{member.role === "employee" && <select aria-label={`Manager for ${member.name}`} value={member.manager_id || ""} onChange={(e) => updateUser(member.id, { manager_id: e.target.value ? Number(e.target.value) : null })}><option value="">No manager</option>{users.filter((candidate) => candidate.role === "manager" && candidate.id !== member.id).map((manager) => <option value={manager.id} key={manager.id}>{manager.name}</option>)}</select>}</div>}
        </div>
      ))}
    </section>
  );

}

export default function App() {
  const [session, setSession] = useState(() => {
    try { return JSON.parse(localStorage.getItem("goal-tracker-session")); } catch { return null; }
  });
  const [goals, setGoals] = useState([]);
  const [users, setUsers] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [activeFilter, setActiveFilter] = useState("all");
  const [pageError, setPageError] = useState("");
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!session?.token) return;
    setPageError("");
    try {
      const requests = [api("/goals", { token: session.token })];
      if (["manager", "admin"].includes(session.user.role)) requests.push(api("/users", { token: session.token }));
      const [goalResult, userResult] = await Promise.all(requests);
      setGoals(goalResult.goals);
      setUsers(userResult?.users || []);
    } catch (error) {
      if (/token|authentication/i.test(error.message)) {
        localStorage.removeItem("goal-tracker-session");
        setSession(null);
      } else {
        setPageError(error.message);
      }
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => { refresh(); }, [refresh]);

  function authenticate(user, token) {
    const value = { user, token };
    localStorage.setItem("goal-tracker-session", JSON.stringify(value));
    setSession(value);
    setLoading(true);
  }
  function signOut() {
    localStorage.removeItem("goal-tracker-session");
    setSession(null);
    setGoals([]);
    setUsers([]);
  }

  const visibleGoals = useMemo(() => activeFilter === "all" ? goals : goals.filter((goal) => goal.status === activeFilter), [activeFilter, goals]);
  const counts = useMemo(() => ({
    total: goals.length,
    pending: goals.filter((goal) => goal.status === "pending").length,
    approved: goals.filter((goal) => goal.status === "approved").length,
    completed: goals.filter((goal) => goal.progress === 100).length,
  }), [goals]);

  if (!session?.token) return <AuthScreen onAuthenticated={authenticate} />;
  const firstName = session.user.name.split(" ")[0];
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="sidebar-brand" href="#"><span className="brand-mark small-mark">O</span><span>orbit<span className="brand-light">/goals</span></span></a>
        <div className="workspace-label">WORKSPACE</div>
        <button className="nav-item active"><span className="nav-icon">◈</span> Goals <span className="nav-count">{counts.total}</span></button>
        {session.user.role !== "employee" && <a className="nav-item" href="#team"><span className="nav-icon">♧</span> People</a>}
        <div className="sidebar-bottom">
          <div className="user-chip"><div className="avatar">{session.user.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</div><div><strong>{session.user.name}</strong><span>{session.user.role}</span></div></div>
          <button className="signout-button" onClick={signOut}>Sign out <span>↗</span></button>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar"><span>My workspace <span className="crumb">/</span> Goals</span><div className="topbar-user"><span>{session.user.name}</span><span className={`role-label role-${session.user.role}`}>{session.user.role}</span></div></header>
        <div className="page-wrap">
          <section className="welcome-row">
            <div><p className="eyebrow">{new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date()).toUpperCase()}</p><h1>Make progress, {firstName}.</h1><p className="muted">A little clarity goes a long way. Here's your goal overview.</p></div>
            <button className="button primary" onClick={() => setShowForm((value) => !value)}>{showForm ? "Close form" : "+ Create a goal"}</button>
          </section>
          <section className="stats-grid">
            <div className="stat-card"><span>Goals in view</span><strong>{counts.total}</strong><small>Across your workspace</small></div>
            <div className="stat-card"><span>Awaiting review</span><strong>{counts.pending}</strong><small>Need a decision</small></div>
            <div className="stat-card"><span>Approved</span><strong>{counts.approved}</strong><small>Good to go</small></div>
            <div className="stat-card"><span>Completed</span><strong>{counts.completed}</strong><small>At 100% progress</small></div>
          </section>
          {showForm && <section className="new-goal-panel"><div className="section-heading"><div><p className="eyebrow">NEW OBJECTIVE</p><h2>Set a meaningful goal</h2></div></div><GoalForm onSave={async (fields) => { await api("/goals", { token: session.token, method: "POST", body: JSON.stringify(fields) }); setShowForm(false); await refresh(); }} onCancel={() => setShowForm(false)} /></section>}
          <section className="goals-section">
            <div className="section-heading"><div><p className="eyebrow">YOUR OBJECTIVES</p><h2>Goals <span className="heading-count">{goals.length}</span></h2></div><label className="filter-label">Status <select value={activeFilter} onChange={(e) => setActiveFilter(e.target.value)}><option value="all">All goals</option><option value="draft">Draft</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Needs changes</option></select></label></div>
            {pageError && <p className="form-error" role="alert">{pageError}</p>}
            {loading ? <div className="empty-state">Loading your workspace…</div> : visibleGoals.length ? <div className="goal-list">{visibleGoals.map((goal) => <GoalCard key={goal.id} goal={goal} token={session.token} user={session.user} onRefresh={refresh} />)}</div> : <div className="empty-state"><div className="empty-icon">✳</div><h3>{activeFilter === "all" ? "Your next big thing starts here." : `No ${activeFilter} goals`}</h3><p>{activeFilter === "all" ? "Create a goal to bring your priorities into focus." : "Try another status filter or create a goal."}</p>{activeFilter === "all" && <button className="button secondary" onClick={() => setShowForm(true)}>Create your first goal</button>}</div>}
          </section>
          {["manager", "admin"].includes(session.user.role) && <div id="team"><TeamPanel token={session.token} users={users} onRefresh={refresh} isAdmin={session.user.role === "admin"} userId={session.user.id} /></div>}
          <footer className="footer-note">Make meaningful work visible. <span>Built for better work.</span></footer>
        </div>
      </main>
    </div>
  );
}
