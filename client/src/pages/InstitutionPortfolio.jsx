import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getInstitutionPortfolio, portfolioPath } from '../lib/portfolio.js';
import Spinner from '../components/Spinner.jsx';

export default function InstitutionPortfolio() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true, error: '', data: null });

  useEffect(() => {
    let active = true;
    setState({ loading: true, error: '', data: null });
    getInstitutionPortfolio(slug || '').then(res => {
      if (!active) return;
      if (!res.ok || !res.data?.portfolio) {
        setState({ loading: false, error: res.data?.error || 'Institution portfolio not found.', data: null });
      } else {
        setState({ loading: false, error: '', data: res.data.portfolio });
      }
    });
    return () => { active = false; };
  }, [slug]);

  if (state.loading) {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <Spinner className="h-8 w-8 text-brand-green" />
      </div>
    );
  }

  if (state.error || !state.data) {
    return (
      <div className="container-page max-w-2xl py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-neutral-ink">Institution Portfolio Unavailable</h1>
        <p className="text-sm text-neutral-muted">{state.error}</p>
        <Link to="/" className="inline-block rounded-xl bg-brand-green px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-green-dark">
          Back to Home
        </Link>
      </div>
    );
  }

  const org = state.data;
  const locationText = [org.city, org.district_name].filter(Boolean).join(', ');

  return (
    <div className="bg-neutral-bg py-8 sm:py-12">
      <div className="container-page max-w-4xl space-y-6">
        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-brand-green-tint/80 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-brand-green-tint text-2xl font-bold text-brand-green-dark ring-1 ring-brand-green/20">
              {org.logo_path ? (
                <img src={org.logo_path} alt={org.organisation_name} className="h-full w-full object-cover" />
              ) : (
                (org.organisation_name || 'I').charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
                  Verified TNV Partner
                </span>
                {org.org_type && (
                  <span className="inline-flex items-center rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
                    {org.org_type}
                  </span>
                )}
              </div>
              <h1 className="font-display text-2xl font-extrabold text-brand-green-dark sm:text-3xl">
                {org.organisation_name}
              </h1>
              <p className="text-sm text-neutral-muted">
                {[locationText, org.approved_at ? `Partner since ${new Date(org.approved_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''].filter(Boolean).join(' · ')}
              </p>
              {org.website && (
                <a
                  href={/^https?:\/\//i.test(org.website) ? org.website : `https://${org.website}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block text-xs font-semibold text-brand-green hover:underline"
                >
                  {org.website} ↗
                </a>
              )}
            </div>
            <div className="shrink-0 rounded-xl bg-brand-green-tint/60 px-4 py-3 text-center">
              <div className="font-display text-2xl font-extrabold text-brand-green-dark">{org.volunteer_count}</div>
              <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-600">Volunteers</div>
            </div>
          </div>

          {org.proposal && (
            <div className="mt-6 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Collaboration &amp; Mission</h2>
              <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-neutral-ink">{org.proposal}</p>
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-brand-green-tint/80">
          <h2 className="font-display text-lg font-bold text-brand-green-dark">
            Active Volunteers ({org.volunteers.length})
          </h2>
          {org.volunteers.length === 0 ? (
            <p className="py-8 text-center text-sm text-neutral-500">No public volunteer profiles linked yet.</p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {org.volunteers.map(v => (
                <Link
                  key={v.tnv_id}
                  to={portfolioPath(v.full_name, v.tnv_id)}
                  className="flex items-center gap-3 rounded-xl border border-neutral-200 p-3 transition-colors hover:border-brand-green hover:bg-brand-green-tint/20"
                >
                  <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-green-tint text-sm font-bold text-brand-green-dark">
                    {v.photo_path ? <img src={v.photo_path} alt="" className="h-full w-full object-cover" /> : (v.full_name || 'V').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-brand-green-dark">{v.full_name}</p>
                    <p className="truncate text-xs text-neutral-muted">
                      {[v.tnv_id, v.district_name, v.wing_name].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
