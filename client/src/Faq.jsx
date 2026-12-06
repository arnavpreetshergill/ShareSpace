import { Link } from 'react-router-dom';
import { ArrowRight, CircleHelp } from 'lucide-react';

const sections = [
  {
    title: 'Getting started',
    questions: [
      ['What is ShareSpace?', <>ShareSpace helps people in a community discover, lend and borrow useful items. The same account can list things for others and request things to borrow.</>],
      ['How do I find an item?', <>Go to <Link className="inline-link" to="/explore">Explore</Link> to search by name or description and filter by category, community, locality, condition or availability. Results default to your community when you are signed in; clear or change that filter to explore elsewhere.</>],
      ['How do I sort by distance?', <>On Explore, choose Closest first and allow location access. Only items with coordinates within the selected radius appear. Choose Newest first to sort by listing date; if location is enabled, its radius filter still applies. You can clear the filters to search without GPS.</>],
      ['How do I list an item?', <>Choose <Link className="inline-link" to="/listings/new">Share a resource</Link>, describe the item, set its condition and maximum borrowing time, and add its approximate locality. You can include up to five JPEG, PNG or WebP photos of up to 5 MB each. Your dashboard lets you edit or delete your listings; items with active loans cannot be deleted.</>],
      ['Can I charge money or set a replacement cost?', <>ShareSpace is for sharing resources and does not process payments. A listing may include an estimated replacement cost; this is used for the community impact estimate, not as a payment or an automatic charge.</>],
    ],
  },
  {
    title: 'Borrowing and returning',
    questions: [
      ['How does a loan work?', <>Open an available item, choose a future pickup date and time, and send a request. The return deadline is calculated by adding the owner&apos;s listed borrowing duration to the chosen pickup time. The owner can accept or decline it. Once accepted, the item is reserved; the owner confirms pickup at or after the chosen time to mark it borrowed and confirms its return to make it available again. The return deadline remains based on the scheduled pickup time, even if pickup happens later.</>],
      ['What do the availability labels mean?', <><strong>Available</strong> items can be requested. <strong>Reserved</strong> means a request has been approved but pickup is not yet confirmed. <strong>Borrowed</strong> means the item is on loan. <strong>Unavailable</strong> means its owner has chosen not to offer it. Only one active reservation or loan is allowed for an item at a time, even for different future dates.</>],
      ['Can I cancel a request or return an item?', <>You can cancel a pending or approved request before pickup from <Link className="inline-link" to="/dashboard">My Dashboard</Link>. Once the item is borrowed, coordinate its return with the owner and mark it ready to return. Only the owner can confirm that the item has actually been returned.</>],
      ['Can I request my own item or send duplicate requests?', <>No. You cannot borrow your own listing or submit a second pending request for the same item. You cannot request an item that is already reserved, borrowed or marked unavailable.</>],
      ['What if the pickup time passes before the owner accepts?', <>The owner cannot approve an outdated request. Cancel the pending request and submit a new one with a future pickup time. If the owner changes the borrowing duration before approval, you also need to cancel and request again so you can see the new return deadline.</>],
      ['What if an approved request reaches its return deadline before pickup?', <>The owner cannot confirm pickup after the agreed return time has passed. Cancel the approved request and, if the item is still available, make a new request with a future pickup time.</>],
      ['What happens if an item is overdue?', <>A borrowed item becomes overdue when its agreed return time passes and the lender has not confirmed its return. Contact the lender through Messages and arrange the return. Marking it ready to return does not finish the loan; the lender must confirm receipt.</>],
      ['When does an overdue loan stop me borrowing or posting?', <>When a borrowed item is <strong>72 hours or more past its return deadline</strong> and its return has not been confirmed, you cannot make a new borrowing request, accept a wanted-post offer, or create a wanted post. Existing pending requests cannot be approved and approved items cannot be picked up while that restriction applies. Return every loan that has reached this threshold and ask its lender to confirm the return; the restriction then clears automatically.</>],
      ['Can I still communicate or return an item while restricted?', <>Yes. You can use Messages to coordinate and mark a borrowed item ready for return. The lender can confirm the return. The restriction is based on unreturned overdue borrowings, not on being a new member or having an overdue item that you lent to someone else.</>],
      ['How are deadlines displayed?', <>Your agreed return time is shown in your local time. The dashboard shows your incoming and outgoing requests, their status and overdue information.</>],
    ],
  },
  {
    title: 'Wanted posts and offers',
    questions: [
      ['What if I cannot find what I need?', <>Create a post on <Link className="inline-link" to="/wanted">Wanted</Link> with a description, category, locality, date needed and expected duration. Community members can respond by offering an existing listing. You can also close or manually mark your post fulfilled.</>],
      ['Which items can I offer on a wanted post?', <>You may offer an item you own only while it is available. An item already reserved, borrowed, marked unavailable or removed cannot be offered. The offer itself does not reserve the item, so it may become unavailable before the requester accepts; the app checks availability again at acceptance.</>],
      ['What happens when a wanted-post offer is accepted?', <>The requester chooses a pickup date and time and accepts the offer. The return deadline is calculated from the listed borrowing duration. The item is immediately reserved, and the post is marked fulfilled. The owner confirms pickup and later confirms the return in the dashboard. Until the reservation is cancelled before pickup or the owner confirms the return, the item cannot be reserved for someone else.</>],
      ['Can I discuss a wanted post before making an offer?', <>Yes. Use <strong>Message requester</strong> on the post. The requester can also message a member who has offered an item. These conversations appear in Messages alongside item conversations.</>],
    ],
  },
  {
    title: 'Alerts, messages and trust',
    questions: [
      ['Will I be reminded about a deadline?', <>While signed in, borrowers and lenders see on-screen alerts for approved or borrowed items due within the next 72 hours, and for overdue borrowed items. Alerts show the local deadline and link to the dashboard. You can dismiss them; they may appear again after a refresh or when the loan&apos;s status changes.</>],
      ['How do messages and notifications work?', <>Use <Link className="inline-link" to="/messages">Messages</Link> to coordinate a pickup or return. Conversations are private to their participants and associated with an item or wanted post. New messages may take a few seconds to appear. The dashboard also shows in-app notifications about activity such as requests and messages.</>],
      ['When can I leave a review?', <>After the lender confirms a return, each participant can review the other once for that transaction, with a rating from one to five stars and optional feedback. A user cannot review themselves or a transaction they did not participate in.</>],
      ['What reviews appear on a listing?', <>The listing shows feedback about its lender from borrowers who completed a loan of that particular item. These are reviews of the lending experience, not separate ratings of the item's quality.</>],
      ['How is reliability calculated?', <>Profiles show completed borrowings and lendings, reviews, and on-time returns based on confirmed transaction history. Members without a completed history are shown as new members rather than being assigned a poor score.</>],
    ],
  },
  {
    title: 'Location, privacy and the assistant',
    questions: [
      ['Do I have to share my location?', <>No. Community and locality filters work without GPS. If you choose to use your location, the browser will ask for permission; you can choose a search radius and see approximate distances for items whose owners added coordinates.</>],
      ['What location details can others see?', <>Listings show a community and approximate locality. Do not include an exact address or room number in public descriptions. Optional coordinates are rounded, and detailed pickup instructions are shown to the owner and the approved borrower.</>],
      ['How does the discovery assistant work?', <>Describe what you need on the Explore page. The assistant searches actual available listings and summarizes possible matches. If the AI service is unavailable, smart keyword search remains available. Distance is shown only when your location is supplied and an item has coordinates; check the listing details before requesting.</>],
      ['What does the community impact estimate mean?', <>The impact page counts recorded members, listings and loans. Estimated purchase costs avoided are calculated from replacement costs supplied for completed loans. They are estimates, not verified savings; no carbon savings are assumed.</>],
    ],
  },
];

export default function Faq() {
  return <div className="container page narrow">
    <div className="page-intro">
      <span className="eyebrow">HERE TO HELP</span>
      <h1>Sharing, <em>made simple.</em></h1>
      <p>Find answers about requests, returns, deadlines and the ShareSpace community.</p>
    </div>
    <div className="panel" style={{display:'flex', gap:12, alignItems:'flex-start', marginBottom:28}}>
      <CircleHelp size={21} aria-hidden="true"/>
      <div><strong>Have an overdue loan?</strong><p style={{margin:'6px 0 0'}}>Return it and ask the lender to confirm receipt. Restrictions are lifted when all loans at least 72 hours overdue have been confirmed returned.</p></div>
    </div>
    {sections.map(section => <section key={section.title} style={{marginBottom:32}}>
      <h2>{section.title}</h2>
      {section.questions.map(([question, answer]) => <details key={question} className="panel" style={{marginBottom:10, padding:'16px 20px'}}>
        <summary style={{cursor:'pointer', fontWeight:700}}>{question}</summary>
        <div style={{paddingTop:12, lineHeight:1.65, color:'#52635a'}}>{answer}</div>
      </details>)}
    </section>)}
    <Link className="button button-dark" to="/explore">Explore resources <ArrowRight size={16}/></Link>
  </div>;
}
