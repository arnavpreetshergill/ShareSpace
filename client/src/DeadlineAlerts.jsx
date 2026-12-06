import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BellRing, X } from 'lucide-react';
import { api } from './api';
import { deadlineAlerts } from './loanDeadlineUtils';
import './deadline-alerts.css';

// Display current deadlines for both sides of a loan. Dismissing one stage
// does not suppress a later overdue or restricted-stage alert.
export default function DeadlineAlerts({ user }) {
  const location = useLocation();
  const [loans, setLoans] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState(() => new Set());
  const refreshRef = useRef(null);

  useEffect(() => {
    let active = true;
    let pending = false;
    setLoans(null);
    setDismissed(new Set());
    if (!user?._id) return () => { active = false; };

    async function refresh() {
      if (!active || pending) return;
      pending = true;
      try {
        const result = await api('/requests');
        if (active) { setLoans({ userId: user._id, data: result }); setNow(Date.now()); }
      } catch (_) {
        // Retain the most recently loaded alerts during a temporary outage.
      } finally { pending = false; }
    }
    function onVisibilityChange() { if (document.visibilityState === 'visible') refresh(); }
    refreshRef.current = refresh;
    refresh();
    const timer = window.setInterval(() => { setNow(Date.now()); refresh(); }, 60000);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => { active = false; if (refreshRef.current === refresh) refreshRef.current = null; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibilityChange); };
  }, [user?._id]);

  // Refresh when navigating back to the dashboard after recording a return.
  useEffect(() => { if (user?._id) { setNow(Date.now()); refreshRef.current?.(); } }, [location.pathname, user?._id]);

  const alerts = useMemo(() => deadlineAlerts(loans && loans.userId === user?._id ? loans.data : null, now).filter(alert => !dismissed.has(alert.key)), [loans, now, dismissed, user?._id]);
  if (!user?._id || !alerts.length) return null;
  return <aside className="deadline-alerts" aria-label="Loan deadline alerts" aria-live="polite">
    {alerts.map(alert => <section className={`deadline-alert ${alert.stage === 'upcoming' ? 'deadline-alert-upcoming' : 'deadline-alert-overdue'}`} key={alert.key}>
      <BellRing size={19} aria-hidden="true" />
      <div className="deadline-alert-content">
        <strong>{alert.heading} {alert.side === 'borrower' ? '(borrowing)' : '(lending)'}</strong>
        <p>{alert.message}</p>
        <p>Due: {new Date(alert.due).toLocaleString()}</p>
        <Link to="/dashboard">View dashboard</Link>
      </div>
      <button type="button" aria-label={`Dismiss ${alert.heading.toLowerCase()} alert`} onClick={() => setDismissed(previous => new Set([...previous, alert.key]))}><X size={17} aria-hidden="true" /></button>
    </section>)}
  </aside>;
}
