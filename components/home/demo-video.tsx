/**
 * The 2½-minute product walkthrough. It loads only when played (preload="none"),
 * so the home page stays light. Music only, no narration; on-screen captions
 * carry the story. Everyone in it is fictional, with a sample credit report.
 */
export function DemoVideo() {
  return (
    <figure className="mt-8">
      <div className="overflow-hidden rounded-xl border border-line bg-navy shadow-card">
        <video
          className="aspect-video w-full"
          controls
          preload="none"
          playsInline
          poster="/demo/loanscope-demo-poster.jpg"
          width={1920}
          height={1080}
          aria-describedby="demo-video-caption"
        >
          <source src="/demo/loanscope-demo.mp4" type="video/mp4" />
          Your browser can&apos;t play this video. The steps below describe the same journey.
        </video>
      </div>
      <figcaption id="demo-video-caption" className="mt-3 text-sm text-muted-foreground">
        A 2½-minute walkthrough: upload a report, see where you qualify and why, apply, and repay. Music only, no narration. The customer
        and the credit report shown are fictional samples.
      </figcaption>
    </figure>
  );
}
