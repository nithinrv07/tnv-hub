import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getInstitutionPortfolio, portfolioPath } from '../lib/portfolio.js';
import Spinner from '../components/Spinner.jsx';

function DetailRow({ label, value }) {
  if (!value) return null;
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 min-w-0">
      <dt className="text-[0.6875rem] font-bold uppercase tracking-wider text-neutral-500">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold text-neutral-ink">{value}</dd>
    </div>
  );
}

export default function InstitutionPortfolio() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [copied, setCopied] = useState(false);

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

  const handleShare = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: state.data?.organisation_name, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch (_e) {}
  };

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
        <Link to="/" className="inline-flex min-h-tap items-center rounded-xl bg-brand-green px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-green-dark">
          Back to Home
        </Link>
      </div>
    );
  }

  const org = state.data;
  const locationText = [org.city, org.district_name, org.state].filter(Boolean).join(', ');
  const logoSrc = org.logo || org.logo_path || '';

  return (
    <div className="bg-neutral-bg py-8 sm:py-12">
      <div className="container-page max-w-5xl space-y-6">
        {/* Hero Card */}
        <section className="rounded-2xl bg-gradient-to-br from-brand-green-tint/70 via-white to-brand-yellow-tint/30 p-6 shadow-sm ring-1 ring-brand-green-tint sm:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <div className="grid h-24 w-24 sm:h-28 sm:w-28 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-md ring-2 ring-brand-green/20">
              {logoSrc ? (
                <img src={logoSrc} alt={`${org.organisation_name} logo`} className="h-full w-full object-contain rounded-xl" />
              ) : (
                <span className="font-display text-3xl font-black text-brand-green-dark">
                  {(org.organisation_name || 'I').charAt(0).toUpperCase()}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {org.is_verified ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                    Verified TNV Partner
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-bold text-neutral-700 ring-1 ring-neutral-200">
                    TNV Partner
                  </span>
                )}
                {org.org_code && (
                  <span className="inline-flex items-center rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-bold text-brand-green-dark ring-1 ring-brand-green/25">
                    {org.org_code}
                  </span>
                )}
                {org.org_type && (
                  <span className="inline-flex items-center rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-neutral-700 ring-1 ring-neutral-200">
                    {org.org_type}
                  </span>
                )}
                {org.participation_type && (
                  <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
                    {org.participation_type === 'volunteer' ? 'Volunteer Partner' : 'TNV Member Organisation'}
                  </span>
                )}
              </div>

              <h1 className="font-display text-2xl font-extrabold text-brand-green-dark sm:text-3xl">
                {org.organisation_name}
              </h1>

              <p className="text-sm text-neutral-600">
                {[
                  locationText,
                  org.starting_year ? `Est. ${org.starting_year}` : '',
                  org.approved_at ? `Partner since ${new Date(org.approved_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''
                ].filter(Boolean).join(' · ')}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {org.website && (
                  <a
                    href={/^https?:\/\//i.test(org.website) ? org.website : `https://${org.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-tap items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-bold text-brand-green-dark ring-1 ring-brand-green/30 hover:bg-brand-green-tint/40"
                  >
                    Visit Website ↗
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex min-h-tap items-center gap-1.5 rounded-xl border border-brand-green/40 bg-white px-3.5 py-1.5 text-xs font-bold text-brand-green-dark hover:bg-brand-green-tint/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-green"
                >
                  {copied ? 'Link Copied' : 'Share Portfolio'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-1 gap-2 shrink-0">
              <div className="rounded-xl bg-white px-4 py-2.5 text-center ring-1 ring-brand-green/20">
                <div className="font-display text-xl font-extrabold text-brand-green-dark">{org.volunteer_count}</div>
                <div className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500">TNV Volunteers</div>
              </div>
              {org.volunteer_strength && (
                <div className="rounded-xl bg-white px-4 py-2.5 text-center ring-1 ring-neutral-200">
                  <div className="font-display text-lg font-extrabold text-neutral-ink">{Number.isFinite(Number(org.volunteer_strength)) ? Number(org.volunteer_strength).toLocaleString('en-IN') : org.volunteer_strength}</div>
                  <div className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500">Org Strength</div>
                </div>
              )}
              {org.years_running && (
                <div className="rounded-xl bg-white px-4 py-2.5 text-center ring-1 ring-neutral-200">
                  <div className="font-display text-lg font-extrabold text-neutral-ink">{org.years_running} yrs</div>
                  <div className="text-[0.625rem] font-bold uppercase tracking-wider text-neutral-500">Active</div>
                </div>
              )}
            </div>
          </div>

          {Array.isArray(org.interests) && org.interests.length > 0 && (
            <div className="mt-6 border-t border-brand-green/10 pt-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Areas of Collaboration</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {org.interests.map(tag => (
                  <span key={tag} className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-brand-green-dark ring-1 ring-brand-green/25">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {org.proposal && (
            <div className="mt-5 rounded-xl border border-neutral-200 bg-white/90 p-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Collaboration &amp; Mission</h2>
              <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-neutral-ink">{org.proposal}</p>
            </div>
          )}
        </section>

        {/* Full Institution Details */}
        <div className="grid gap-6 md:grid-cols-3">
          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-neutral-200 space-y-3">
            <h2 className="font-display text-base font-bold text-brand-green-dark">Organisation &amp; Registration</h2>
            <dl className="grid gap-2.5">
              <DetailRow label="Organisation ID" value={org.org_code} />
              <DetailRow label="Category" value={org.org_type} />
              <DetailRow label="Registered Body" value={org.is_registered === 'yes' ? 'Yes' : org.is_registered === 'no' ? 'No' : null} />
              <DetailRow label="Registration Number" value={org.reg_number} />
              <DetailRow label="Year Established" value={org.starting_year} />
              <DetailRow label="Volunteer Strength" value={Number.isFinite(Number(org.volunteer_strength)) ? Number(org.volunteer_strength).toLocaleString('en-IN') : org.volunteer_strength} />
            </dl>
          </section>

          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-neutral-200 space-y-3">
            <h2 className="font-display text-base font-bold text-brand-green-dark">Location &amp; Jurisdiction</h2>
            <dl className="grid gap-2.5">
              <DetailRow label="Address" value={org.address} />
              <DetailRow label="City & PIN" value={[org.city, org.pincode].filter(Boolean).join(' - ')} />
              <DetailRow label="District" value={org.district_name} />
              <DetailRow label="Chennai Zone / Ward" value={org.zone_name ? `${org.zone_name}${org.ward ? ` · Ward ${org.ward}` : ''}` : null} />
              <DetailRow label="Constituency / Area / Locality" value={[org.assembly_constituency, org.panchayat].filter(Boolean).join(' · ')} />
              <DetailRow label="State / Country" value={[org.state, org.country].filter(Boolean).join(', ')} />
            </dl>
          </section>

          <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-neutral-200 space-y-3">
            <h2 className="font-display text-base font-bold text-brand-green-dark">Leadership &amp; Contacts</h2>
            <dl className="grid gap-2.5">
              {Array.isArray(org.authority_persons) && org.authority_persons.length > 0 ? (
                org.authority_persons.map((a, idx) => (
                  <DetailRow
                    key={`auth-${idx}`}
                    label={idx === 0 ? 'Authority Person' : `Authority Person #${idx + 1}`}
                    value={[a.name, a.designation].filter(Boolean).join(' · ')}
                  />
                ))
              ) : (
                <DetailRow label="Authority Person" value={[org.chairperson_name, org.chairperson_designation].filter(Boolean).join(' · ')} />
              )}
              <DetailRow label="Point of Contact" value={[org.poc_name, org.poc_designation].filter(Boolean).join(' · ')} />
              <DetailRow label="Secondary / Nodal Contact" value={[org.nodal_name, org.nodal_designation].filter(Boolean).join(' · ')} />
            </dl>
          </section>
        </div>

        {/* Linked Volunteers */}
        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-brand-green-tint/80">
          <h2 className="font-display text-lg font-bold text-brand-green-dark">
            Active Volunteers ({org.volunteers.length})
          </h2>
          {org.volunteers.length === 0 ? (
            <p className="py-8 text-center text-sm text-neutral-500">No public volunteer profiles linked yet.</p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {org.volunteers.map(v => (
                <Link
                  key={v.tnv_id}
                  to={portfolioPath(v.full_name, v.tnv_id)}
                  className="flex min-h-tap items-center gap-3 rounded-xl border border-neutral-200 p-3 transition-colors hover:border-brand-green hover:bg-brand-green-tint/20"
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
