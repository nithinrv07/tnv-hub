-- Migration: Add Volunteer Registration enhancement fields
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS study_standard text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS degree text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS year_of_study text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS qualification text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS participation_type text;

DROP VIEW IF EXISTS profiles_public CASCADE;
CREATE OR REPLACE VIEW profiles_public AS
SELECT 
  p.id,
  p.full_name,
  p.username,
  p.email,
  p.phone,
  p.district_id,
  d.name as district_name,
  p.assembly_constituency,
  p.panchayat,
  p.category,
  p.affiliation,
  p.organization_name,
  p.work_study_status,
  p.employer_name,
  p.company_area,
  p.occupation,
  p.study_standard,
  p.degree,
  p.year_of_study,
  p.subject,
  p.qualification,
  p.participation_type,
  p.blood_group,
  p.status,
  p.role,
  w.name as wing_name,
  p.wing_to_join,
  p.department,
  p.mode_of_work,
  p.previous_experience,
  p.past_field_work,
  p.membership_paid,
  p.tnv_id,
  p.photo_path,
  p.aadhaar_last4,
  p.created_at
FROM profiles p
LEFT JOIN districts d ON d.id = p.district_id
LEFT JOIN wings w ON w.id = p.wing_id;
