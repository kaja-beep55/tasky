-- ============================================================
-- Tasky — seed data (run LAST, after schema/policies/functions)
-- Uses fixed UUIDs so the demo is repeatable.
-- ============================================================

-- ---------- demo users (auth.users rows must be created via
-- Supabase Auth sign-up or the Admin API — passwords live there only.
-- These profile rows assume you created two auth users with these ids
-- and email+password credentials through Supabase Auth.) ----------

insert into public.profiles (id, name, country, state, coin_balance)
values
  ('00000000-0000-4000-8000-000000000001', 'Rahim', 'India', 'West Bengal', 250),
  ('00000000-0000-4000-8000-000000000002', 'Priya', 'India', 'Maharashtra', 180)
on conflict (id) do nothing;

-- ---------- demo tasks ----------
insert into public.tasks
  (task_number, title, image_path, target_url, description, reward_coins, what_to_do, rules)
values
  (1001, 'Watch YouTube Video', null, 'https://www.youtube.com',
   'Watch the video and provide genuine feedback.', 50,
   '["Open the target link","Watch the full video carefully","Record your feedback and send it on WhatsApp"]',
   '["Watch the complete video without skipping","Feedback must be genuine and your own","One submission per task"]'),
  (1002, 'Healthy Habit Survey', null, 'https://www.google.com',
   'Answer a short survey about your daily healthy habits.', 30,
   '["Open the survey link","Answer all questions honestly","Send a confirmation on WhatsApp"]',
   '["All questions must be answered","Do not submit multiple times","Complete within 24 hours"]'),
  (1003, 'App Feedback Review', null, 'https://www.wikipedia.org',
   'Try the app and share an honest short review.', 40,
   '["Open the app link","Explore the main features","Send your review video on WhatsApp"]',
   '["Review must be honest","Mention at least two features","Send the video on WhatsApp to confirm"]')
on conflict (task_number) do nothing;

-- ---------- grant the first admin (replace with your auth user id) ----------
-- insert into public.admin_roles (user_id)
-- values ('<your-admin-auth-user-uuid>');
