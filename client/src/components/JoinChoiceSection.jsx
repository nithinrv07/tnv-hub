import { Link } from 'react-router-dom';
import { ENABLE_TNV_365_BANNER } from '../lib/membershipConfig.js';

const FREE_BULLETS = [
  'Participate in social initiatives',
  'Volunteer in district-level activities',
  'Access general volunteering opportunities'
];

const SUPPORTING_BULLETS = [
  'Exclusive Supporting Member ID',
  'Annual Membership Certificate',
  "A tree will be planted in your name (or a loved one's name)",
  'Access to Leadership and Development Sessions',
  'Supporting Members Network',
  'Annual Impact Report',
  'Special Member Recognition'
];

function CheckIcon({ className = 'text-brand-green' }) {
  return (
    <svg className={`mt-0.5 h-4 w-4 shrink-0 ${className}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M16.704 5.29a1 1 0 010 1.414l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.414L8.5 12.086l6.793-6.796a1 1 0 011.414 0z" clipRule="evenodd" />
    </svg>
  );
}

export default function JoinChoiceSection({ showBanner = ENABLE_TNV_365_BANNER, showSecondaryLinks = true }) {
  return (
    <section className="py-10 sm:py-14" aria-labelledby="join-tnv-heading">
      <div className="container-page max-w-6xl">
        {/* Header */}
        <header className="mx-auto max-w-3xl text-center">
          <h1 id="join-tnv-heading" className="font-display text-3xl font-extrabold tracking-tight text-brand-green-dark sm:text-4xl lg:text-[2.75rem]">
            Join Tamil Nadu Volunteers
          </h1>
          <p lang="ta" translate="no" className="notranslate mt-2 font-display text-base font-bold text-brand-green sm:text-lg">
            தமிழ்நாடு தன்னார்வலர்களுடன் இணையுங்கள்
          </p>
          <p className="mt-3 text-base leading-relaxed text-neutral-700 sm:text-lg">
            Be a part of the movement. Choose how you would like to participate.
          </p>
        </header>

        {/* Compact TNV 365 Campaign Banner (config-toggleable) */}
        {showBanner && (
          <div className="mt-8 overflow-hidden rounded-2xl border border-[#DFC98A] bg-[#FAF6EC] shadow-sm">
            <div className="grid items-center md:grid-cols-[1.35fr_1fr]">
              <div className="p-6 sm:p-8">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#D4B055] bg-white px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-[#6A4D00]">
                  TNV 365
                </div>
                <h2 className="mt-3 font-display text-xl font-extrabold tracking-tight text-brand-green-dark sm:text-2xl">
                  One Year. One Contribution. One Movement.
                </h2>
                <p className="mt-2 font-display text-base font-extrabold text-[#1E3A2F] sm:text-lg tabular-nums">
                  ₹1 Per Day | ₹365 Per Year
                </p>
                <p className="mt-2 text-sm leading-relaxed text-neutral-700">
                  365 Days – 365 Rupees – One Supporting Member – One Stronger Tamil Nadu.
                </p>
              </div>
              <div className="relative h-48 w-full overflow-hidden bg-brand-green-tint/40 md:h-full md:min-h-[210px]">
                <img
                  src="/tnv-365-banner.jpg"
                  alt="Tamil Nadu Volunteers planting a tree sapling together"
                  className="h-full w-full object-cover"
                  onError={e => {
                    if (!e.currentTarget.dataset.fallback) {
                      e.currentTarget.dataset.fallback = '1';
                      e.currentTarget.src = '/gallery/tree-planting-800.webp';
                    }
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Two-Column Equal-Height Participation Cards */}
        <div className="mt-8 grid gap-6 md:grid-cols-2 md:items-stretch">
          {/* Card 1: Free Volunteer */}
          <article className="flex flex-col justify-between rounded-2xl border border-brand-green/25 bg-white p-6 shadow-sm sm:p-8">
            <div>
              <span className="inline-flex items-center rounded-full border border-brand-green/25 bg-brand-green-tint px-3 py-1 text-xs font-bold text-brand-green-dark">
                Open to Everyone
              </span>
              <h2 className="mt-4 font-display text-2xl font-extrabold text-neutral-ink">
                Become a Volunteer
              </h2>
              <div className="mt-3 flex items-baseline gap-2.5">
                <span className="font-display text-3xl font-black tracking-tight text-brand-green">FREE</span>
                <span className="text-sm font-semibold text-neutral-600">No Registration Fee</span>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-neutral-700 sm:text-base">
                Join our volunteering network and contribute your time, skills and dedication towards society.
              </p>
              <ul className="mt-5 space-y-2.5 text-sm font-medium text-neutral-ink">
                {FREE_BULLETS.map(item => (
                  <li key={item} className="flex items-start gap-2.5">
                    <CheckIcon className="text-brand-green" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7 pt-4 border-t border-neutral-100">
              <Link
                to="/register?type=individual&plan=free"
                className="btn-primary min-h-tap w-full rounded-xl px-6 py-3.5 text-center text-sm font-bold shadow-sm sm:text-base"
              >
                Register as Volunteer
              </Link>
            </div>
          </article>

          {/* Card 2: Annual Supporting Membership (TNV 365) */}
          <article className="flex flex-col justify-between rounded-2xl border-2 border-[#D4B055] bg-[#FFFCF5] p-6 shadow-sm sm:p-8">
            <div>
              <span className="inline-flex items-center rounded-full border border-[#D4B055] bg-[#FBF2D8] px-3 py-1 text-xs font-bold text-[#6A4D00]">
                Annual Supporting Membership
              </span>
              <h2 className="mt-4 font-display text-2xl font-extrabold text-neutral-ink">
                Become a Supporting Member
              </h2>
              <div className="mt-3 flex items-baseline gap-2.5">
                <span className="font-display text-3xl font-black tracking-tight text-[#124D29] tabular-nums">₹365 / Year</span>
                <span className="text-sm font-semibold text-neutral-700">Just ₹1 per day.</span>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-neutral-700 sm:text-base">
                Support the growth and sustainability of Tamil Nadu Volunteers through an annual membership contribution.
              </p>
              <ul className="mt-5 space-y-2.5 text-sm font-medium text-neutral-ink">
                {SUPPORTING_BULLETS.map(item => (
                  <li key={item} className="flex items-start gap-2.5">
                    <CheckIcon className="text-[#8A6300]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7 pt-4 border-t border-[#EEDFB4]">
              <Link
                to="/supporting-member"
                className="btn min-h-tap w-full rounded-xl bg-[#182B22] px-6 py-3.5 text-center text-sm font-bold text-white shadow-sm hover:bg-[#0F1E17] sm:text-base"
              >
                Become a Supporting Member
              </Link>
            </div>
          </article>
        </div>

        {/* Inclusive Footnote */}
        <p className="mx-auto mt-6 max-w-2xl text-center text-sm font-medium text-neutral-700">
          Both categories are part of the same TNV community. General volunteering opportunities remain accessible to everyone.
        </p>

        {showSecondaryLinks && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-neutral-600">
            <Link to="/register?type=institution" className="font-semibold text-brand-green-dark hover:underline">
              Collaborate as Institution / NGO &rarr;
            </Link>
            <Link to="/register?type=club" className="font-semibold text-brand-green-dark hover:underline">
              Join via TNV Club &rarr;
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
