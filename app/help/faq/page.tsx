import Link from 'next/link';
import AppHeader from '@/components/AppHeader';
import HelpTabs from '@/components/help/HelpTabs';
import { HELP_FAQ } from '@/lib/help/faq';

export const metadata = {
  title: 'Help · FAQ',
};

export default function HelpFaqPage() {
  return (
    <div className="app-shell help-page">
      <AppHeader title="Help" utilityDoneHref="/" utilityDoneLabel="Close" />
      <HelpTabs />

      <header className="help-hero">
        <p className="help-hero__kicker">FAQ</p>
        <h1 className="help-hero__title">Quick answers.</h1>
        <p className="help-hero__read">
          Straight answers about the app, offline use, your data and notifications.
        </p>
      </header>

      <section className="help-faq" aria-label="Frequently asked questions">
        {HELP_FAQ.map((item) => (
          <details key={item.id} className="help-faq__item">
            <summary className="help-faq__question">{item.question}</summary>
            <div className="help-faq__answer">
              <p>{item.answer}</p>
              {item.link ? (
                <Link href={item.link.href} className="help-inline-link">
                  {item.link.label}
                </Link>
              ) : null}
            </div>
          </details>
        ))}
      </section>

      <section className="help-panel help-more" aria-label="Still need help">
        <h2 className="help-panel__title">Still need a hand?</h2>
        <p className="help-panel__text">
          Send feedback, a bug or an idea through Contact, or email{' '}
          <a href="mailto:support@dokkit.space" className="help-inline-link">
            support@dokkit.space
          </a>
          .
        </p>
        <div className="help-more__links">
          <Link href="/help/contact" className="btn btn-steel">
            Contact us
          </Link>
          <Link href="/help" className="btn btn-ghost">
            Open tutorials
          </Link>
        </div>
      </section>
    </div>
  );
}
