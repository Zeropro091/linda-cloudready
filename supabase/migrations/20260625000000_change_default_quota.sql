-- Change default quota on profiles table to 1
ALTER TABLE public.profiles ALTER COLUMN quota SET DEFAULT 1;

-- Update handle_new_user trigger function to use 1 instead of 5
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
DECLARE
  signup_role text;
BEGIN
  -- Get role from metadata, default to 'user'
  signup_role := COALESCE(new.raw_user_meta_data->>'role', 'user');

  -- Enforce specific emails override role
  IF new.email = 'admin@admin.com' THEN
    signup_role := 'admin';
  ELSIF new.email = 'dev@dev.com' THEN
    signup_role := 'dev';
  END IF;

  INSERT INTO public.profiles (id, email, role, quota, full_name, pen_name, bio, profile_photo, phone_number, city)
  VALUES (
    new.id,
    new.email,
    signup_role,
    CASE
      WHEN signup_role IN ('admin', 'dev') THEN 999
      ELSE 1
    END,
    COALESCE(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      split_part(new.email, '@', 1)
    ),
    nullif(trim(COALESCE(new.raw_user_meta_data->>'pen_name', '')), ''),
    nullif(trim(COALESCE(new.raw_user_meta_data->>'bio', '')), ''),
    nullif(trim(COALESCE(new.raw_user_meta_data->>'profile_photo', '')), ''),
    nullif(trim(COALESCE(new.raw_user_meta_data->>'phone_number', '')), ''),
    nullif(trim(COALESCE(new.raw_user_meta_data->>'city', '')), '')
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
