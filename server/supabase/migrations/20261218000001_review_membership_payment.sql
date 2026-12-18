-- Serialize updates to the shared proof document across API instances.
create index if not exists audit_log_action_at_idx on public.audit_log(action, at desc);
create index if not exists payments_gateway_ref_idx on public.payments(gateway_ref);

create or replace function public.review_membership_payment(
  member_id uuid, decision text, reference text default null, proof_image text default null,
  previous_receipt text default null
) returns jsonb language plpgsql set search_path = public as $$
declare
  proofs jsonb;
  proof jsonb;
  receipt text;
  paid boolean;
  stamp timestamptz;
  n text;
begin
  if decision is null or decision not in ('submit','approve','reject') then
    raise exception 'Invalid payment action';
  end if;
  perform pg_advisory_xact_lock(hashtext('payment_proofs'));
  select membership_paid into strict paid from profiles where id = member_id for update;
  select detail->'items' into proofs from audit_log where action = 'payment_proofs' order by at desc limit 1;
  if found and jsonb_typeof(proofs) is distinct from 'array' then raise exception 'Invalid proof data'; end if;
  select item into proof from jsonb_array_elements(proofs) item where item->>'profile_id' = member_id::text limit 1;
  stamp := clock_timestamp();
  if decision = 'submit' then
    if paid then return jsonb_build_object('error','Membership already paid.', 'status',409); end if;
    if nullif(reference,'') is null then raise exception 'Missing payment reference'; end if;
    if exists (select 1 from payments where gateway_ref = reference and status = 'paid')
      or exists (select 1 from jsonb_array_elements(proofs) p where p->>'gateway_ref' = reference
        and p->>'profile_id' <> member_id::text and p->>'status' <> 'rejected') then
      return jsonb_build_object('error','Payment reference already in use.', 'status',409);
    end if;
    proof := jsonb_build_object('profile_id',member_id,'gateway_ref',reference,'screenshot',proof_image,
      'amount_inr',365,'created_at',stamp,'status','pending_verification','payment_status','pending_verification');
  else
    if proof is null then raise exception 'No payment proof found'; end if;
    receipt := coalesce(proof->>'receipt_no',proof->>'voided_receipt',previous_receipt);
    if decision = 'approve' then
      if paid then return jsonb_build_object('error','Already approved.', 'status',409); end if;
      if exists (select 1 from payments where gateway_ref = proof->>'gateway_ref' and status = 'paid' and profile_id <> member_id) then
        return jsonb_build_object('error','Payment reference already in use.', 'status',409);
      end if;
      if receipt is null then
        n := nextval('receipt_no_seq')::text;
        receipt := 'TNV-R-' || to_char(stamp at time zone 'Asia/Kolkata','YYYY') || '-' || lpad(n,greatest(4,length(n)),'0');
      end if;
      insert into payments(profile_id,amount_inr,status,gateway_ref,receipt_no,paid_at)
        values(member_id,365,'paid',proof->>'gateway_ref',receipt,stamp)
        on conflict(receipt_no) do update set status='paid', paid_at=stamp, gateway_ref=excluded.gateway_ref
        where payments.profile_id=member_id;
      if not found then raise exception 'Receipt conflict'; end if;
      proof := proof || jsonb_build_object('status','paid','payment_status','paid','receipt_no',receipt,'paid_at',stamp);
    else
      update payments set status='failed' where profile_id=member_id and receipt_no=receipt;
      proof := proof || jsonb_build_object('status','rejected','payment_status','rejected','voided_receipt',receipt,'receipt_no',null,'paid_at',null);
    end if;
    update profiles set membership_paid=(decision='approve') where id=member_id;
  end if;
  select coalesce(jsonb_agg(item),'[]'::jsonb) into proofs from jsonb_array_elements(proofs) item
    where item->>'profile_id' is distinct from member_id::text;
  insert into audit_log(action,detail,at) values('payment_proofs',jsonb_build_object('items',jsonb_build_array(proof)||proofs),stamp);
  return jsonb_build_object('success',true,'status',proof->>'status','receipt_no',proof->>'receipt_no','paid_at',proof->>'paid_at','gateway_ref',proof->>'gateway_ref');
end;
$$;
revoke all on function public.review_membership_payment(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.review_membership_payment(uuid,text,text,text,text) to service_role;

-- Reject a stale list instead of losing another instance's donation.
create or replace function public.save_snapshot_if_current(snapshot_key text, expected_id uuid, payload jsonb)
returns uuid language plpgsql set search_path = public as $$
declare
  current_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext(snapshot_key));
  select id into current_id from audit_log where action=snapshot_key order by at desc limit 1;
  if current_id is distinct from expected_id then return null; end if;
  insert into audit_log(action,detail,at) values(snapshot_key,payload,clock_timestamp()) returning id into current_id;
  return current_id;
end;
$$;
revoke all on function public.save_snapshot_if_current(text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.save_snapshot_if_current(text,uuid,jsonb) to service_role;
