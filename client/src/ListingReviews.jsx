import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { api } from './api';
import './listing-reviews.css';

// These are reviews of the lender from completed loans of this particular item.
export default function ListingReviews({ itemId }) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api(`/items/${encodeURIComponent(itemId)}/reviews?page=${page}`)
      .then(data => { if (active) setResult(data); })
      .catch(err => { if (active) { setResult(null); setError(err.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [itemId, page, retry]);

  return <section className="listing-reviews" aria-labelledby="listing-reviews-title">
    <h2 id="listing-reviews-title">Borrower reviews</h2>
    <p className="listing-reviews-intro">Feedback about the lender from completed loans of this item.</p>
    {loading ? <p role="status"><span className="spinner" aria-hidden="true"/> Loading reviews...</p>
      : error ? <><div className="alert" role="alert">Could not load reviews: {error}</div><button className="button button-outline small" type="button" onClick={() => setRetry(n => n + 1)}>Try again</button></>
      : result && result.total > 0 ? <>
        <p className="listing-reviews-summary"><Star size={17} aria-hidden="true"/> <strong>{Number(result.average).toFixed(1)} / 5</strong> <span>from {result.total} {result.total === 1 ? 'review' : 'reviews'}</span></p>
        <div className="listing-reviews-list">{result.reviews.map(review => <article className="listing-review" key={review._id}>
          <div className="listing-review-meta">
            {review.reviewer?._id ? <Link to={'/users/' + review.reviewer._id}>{review.reviewer.name || 'Community member'}</Link> : <span>{review.reviewer?.name || 'Community member'}</span>}
            <time dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}</time>
          </div>
          <div className="listing-review-rating" aria-label={`${review.rating} out of 5 stars`}>{Array.from({ length: 5 }, (_, i) => <Star key={i} size={15} fill={i < review.rating ? 'currentColor' : 'none'} aria-hidden="true" />)}</div>
          {review.comment && <p className="listing-review-comment">{review.comment}</p>}
        </article>)}</div>
        {result.pages > 1 && <div className="pagination" aria-label="Review pages"><button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button><span>Page {result.page} of {result.pages}</span><button type="button" disabled={page >= result.pages} onClick={() => setPage(p => p + 1)}>Next</button></div>}
      </> : <p className="listing-reviews-empty">No borrower reviews for this listing yet.</p>}
  </section>;
}
