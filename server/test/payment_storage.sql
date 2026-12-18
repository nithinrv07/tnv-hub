-- Run on a disposable database with the payment migration and minimal profile fixtures.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  result jsonb;
  receipt text;
  version uuid;
begin
  insert into profiles(id) values (a),(b);
  result := review_membership_payment(a,'submit','512345678901');
  assert result->>'status'='pending_verification' and not exists(select from payments where profile_id=a);
  result := review_membership_payment(b,'submit','512345678901');
  assert result->>'status'='409';
  result := review_membership_payment(a,'approve');
  receipt := result->>'receipt_no';
  assert receipt is not null and (select membership_paid from profiles where id=a);
  assert (review_membership_payment(a,'approve')->>'status')='409';
  perform review_membership_payment(a,'reject');
  assert not exists(select from payments where profile_id=a and status='paid');
  assert (review_membership_payment(a,'approve')->>'receipt_no')=receipt;
  version := save_snapshot_if_current('test_donations',null,'[]');
  assert version is not null;
  assert save_snapshot_if_current('test_donations',null,'[]') is null;
  assert save_snapshot_if_current('test_donations',version,'[]') is not null;
end;
$$;
rollback;
