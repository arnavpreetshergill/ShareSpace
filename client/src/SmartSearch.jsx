import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Sparkles } from 'lucide-react';
import { api } from './api';

export default function SmartSearch({ user, community, coords }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function search(event) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const body = { query };
      if (community.trim()) body.community = community.trim();
      if (coords) {
        body.latitude = coords.latitude;
        body.longitude = coords.longitude;
      }
      setResult(await api('/ai/search', { method: 'POST', body }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return <details className="smart-search">
    <summary><Sparkles size={17}/> Need help finding something? <ChevronDown size={16}/></summary>
    {user ? <form onSubmit={search} aria-busy={loading}>
      <p>Describe what you need and we&apos;ll search real community listings.</p>
      <div className="search-row">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="I need something to fix my bicycle..." aria-label="Describe what you need" required />
        <button className="button button-dark" type="submit" disabled={loading}>
          {loading ? <><span className="spinner" aria-hidden="true"/> Searching...</> : 'Find items'}
        </button>
      </div>
      {loading && <p role="status" aria-live="polite">Searching community listings...</p>}
    </form> : <p><Link to="/login">Log in</Link> to use the assistant.</p>}
    {error && <div className="alert" role="alert">{error}</div>}
    {result && <div className="smart-results" aria-live="polite">
      <p>{result.source === 'ai' ? 'AI-assisted results' : 'Smart search results'}</p>
      <p>{result.summary}</p>
      {(result.results || []).map(({ item, reason, distanceKm }) =>
        <Link key={item._id} to={'/items/' + item._id}>
          {item.title} - {reason}{item.condition ? `; condition: ${item.condition}` : ''}{distanceKm != null ? `; approximately ${distanceKm} km away` : ''} <ArrowRight size={14}/>
        </Link>
      )}
    </div>}
  </details>;
}
