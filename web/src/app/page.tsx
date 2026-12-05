import Link from "next/link";

export default function Home() {
  return (
    <>
      <section className="hero">
        <h1>Freelance work, paid by escrow.</h1>
        <p className="lead">
          Clients lock USDC for each milestone up front. Freelancers get paid when work is approved, or automatically if
          the client goes quiet. Disagreements go to a jury of staked users picked at random by Chainlink VRF.
        </p>
        <div className="row">
          <Link className="btn" href="/jobs/new">
            Post a job
          </Link>
          <Link className="btn secondary" href="/disputes">
            Become a juror
          </Link>
          <Link className="btn secondary" href="/profile/edit">
            Build your portfolio
          </Link>
        </div>
      </section>
      <div className="grid">
        <section className="card">
          <h3>For clients</h3>
          <ol className="steps">
            <li>Split the job into milestones with deadlines.</li>
            <li>Fund them all in one transaction.</li>
            <li>Approve each delivery, or dispute it during the review window.</li>
            <li>Missed deadlines can be refunded to you.</li>
          </ol>
        </section>
        <section className="card">
          <h3>For freelancers</h3>
          <ol className="steps">
            <li>See the money is locked before you start.</li>
            <li>Submit work as a link or an IPFS upload.</li>
            <li>If the client doesn&apos;t respond in time, anyone can release your payment.</li>
            <li>Show verified credentials and your IPFS portfolio on your profile.</li>
          </ol>
        </section>
        <section className="card">
          <h3>For jurors</h3>
          <ol className="steps">
            <li>Stake USDC to join the jury pool.</li>
            <li>When drawn, commit a hidden vote, then reveal it.</li>
            <li>Vote with the majority to share the fee and penalties.</li>
            <li>Vote against it, or fail to reveal, and lose part of your stake.</li>
          </ol>
        </section>
      </div>
    </>
  );
}
