-- Sample data for the Neon `dev` branch ONLY. Never run against the main branch.
-- Names, numbers and posts are made up to exercise the screens.
begin;
insert into users (id, wallet, handle, display_name, avatar_url) values
  ('00000000-0000-4000-8000-000000000001','0x0000000000000000000000000000000000000001','kairivers','Kai Rivers','/photos/kai.webp'),
  ('00000000-0000-4000-8000-000000000002','0x0000000000000000000000000000000000000002','rae','Rae',null),
  ('00000000-0000-4000-8000-000000000003','0x0000000000000000000000000000000000000003','ch3','Channel 3',null),
  ('00000000-0000-4000-8000-000000000004','0x0000000000000000000000000000000000000004','mila','Mila',null)
on conflict do nothing;
insert into channels (id, owner_id, slug, name, tagline, avatar_url, cover_url, coin_chain, coin_ticker, door_usd) values
  ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','kai','Kai Rivers','Unreleased verses. The crowd picks the beat.','/photos/kai.webp','/photos/hero-cypher.webp','base','KAI','10'),
  ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','studio-b','Studio B','Producers face off live.',null,'/photos/hands.webp',null,null,'5'),
  ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','channel-3','Channel 3','Open mic every night.',null,'/photos/stage.webp',null,null,'10')
on conflict do nothing;
insert into live_sessions (channel_id, title, viewer_count, started_at) values
  ('10000000-0000-4000-8000-000000000001','Night Market Cypher',1284, now() - interval '72 minutes'),
  ('10000000-0000-4000-8000-000000000002','Beat Battle',212, now() - interval '20 minutes'),
  ('10000000-0000-4000-8000-000000000003','Open Mic',96, now() - interval '9 minutes');
insert into scheduled_shows (channel_id, title, starts_at) values
  ('10000000-0000-4000-8000-000000000001','Producer Table reveal', now() + interval '2 days'),
  ('10000000-0000-4000-8000-000000000003','Sunday Service live', now() + interval '4 days');
insert into follows (user_id, channel_id) values ('00000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001') on conflict do nothing;
insert into wall_posts (channel_id, author_id, body, created_at) values
  ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','Friday cannot come fast enough. Backstage tonight was something else.', now() - interval '2 hours');
insert into tracks (channel_id, title, audio_url, duration_s, holders_only) values
  ('10000000-0000-4000-8000-000000000001','Unreleased No. 4 (live)','https://example.invalid/track.mp3',161,true);
commit;
