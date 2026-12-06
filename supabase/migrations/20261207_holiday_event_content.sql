-- Review before applying. Edit only the three exact December placeholders.
BEGIN;

do $$
begin
  if not exists (select 1 from public.events where id = 48 and event_date = date '2026-12-10')
    or not exists (select 1 from public.events where id = 50 and event_date = date '2026-12-24')
    or not exists (select 1 from public.events where id = 51 and event_date = date '2026-12-31') then
    raise exception 'Verify holiday event IDs before applying content';
  end if;
end
$$;

-- Preserve later operator edits; the only eligible rows are the known placeholders.
with updated as (
  update public.events
  set title = 'I Luv Hip Hop Thursdays with DJ 3D', theme = 'Christmas season',
      sub_theme = null, description = 'DJ 3D at Dulcé Lounge. No cover charge. J$500 mixed-drink special for this edition.',
      event_time = '9:00 PM', venue_name = 'Dulcé Lounge', venue_address = '22 Barbican Road, Kingston',
      flyer_url = '/flyers/ilhh-dec10-2026.webp', is_featured = true, is_special = false, updated_at = now()
  where id = 48 and event_date = date '2026-12-10' and title = 'ILHH Weekly'
  returning id
)
insert into public.event_djs(event_id, dj_name, dj_description, is_resident)
select id, 'DJ 3D', null, false from updated
where not exists (select 1 from public.event_djs d where d.event_id = updated.id and lower(d.dj_name) = 'dj 3d');

with updated as (
  update public.events
  set title = 'I Luv Hip Hop Christmas Eve', theme = 'Christmas Eve',
      sub_theme = 'Christmas costumes and gear encouraged',
      description = 'Christmas Eve with Blaxxtar as Santa Claus and DJ Andre Millwood. Free admission.',
      event_time = null, venue_name = 'Dulcé Lounge', venue_address = '22 Barbican Road, Kingston',
      flyer_url = '/flyers/ilhh-christmas-eve-2026.webp', is_featured = true, is_special = true, updated_at = now()
  where id = 50 and event_date = date '2026-12-24' and title = 'ILHH Weekly'
  returning id
)
insert into public.event_djs(event_id, dj_name, dj_description, is_resident)
select updated.id, headline.dj_name, headline.dj_description, false
from updated cross join (values ('Blaxxtar', 'As Santa Claus'), ('DJ Andre Millwood', null)) as headline(dj_name, dj_description)
where not exists (select 1 from public.event_djs d where d.event_id = updated.id and lower(d.dj_name) = lower(headline.dj_name));

update public.events
set title = 'I Luv Hip Hop New Year’s Eve', theme = 'Great Gatsby Masquerade',
    sub_theme = 'Great Gatsby Masquerade',
    description = 'Ring in the new year with I Luv Hip Hop at the Great Gatsby Masquerade.',
    event_time = null, venue_name = null, venue_address = null, flyer_url = '/flyers/ilhh-nye-2026-type.svg',
    is_featured = true, is_special = true, updated_at = now()
where id = 51 and event_date = date '2026-12-31' and title = 'ILHH Weekly';

insert into public.event_admission_settings (event_id) values (51) on conflict (event_id) do nothing;

-- Public Picflow index (verified Dec 6, 2026); link only, no photo republication.
insert into public.galleries(title, partner_name, gallery_url, description, source_label, allow_download, status)
select albums.title, 'Skkan Media Entertainment', albums.url, 'Official photography partner album', 'SkkanMe on Picflow', false, 'published'
from (values
  (1, 'I Love Hip Hop Thursdays · June 5th, 2025', 'https://skkanme.picflow.com/2zaf6kq1uq'),
  (2, 'I Love Hip Hop Thursdays · June 12th, 2025', 'https://skkanme.picflow.com/am4x7pu7j9'),
  (3, 'I Love Hip Hop Thursdays · June 19th, 2025', 'https://skkanme.picflow.com/2u94mqvi9w'),
  (4, 'I Love Hip Hop Thursdays · June 26th, 2025', 'https://skkanme.picflow.com/gyseig1yxu'),
  (5, 'I Love Hip Hop Thursdays · July 17th, 2025', 'https://skkanme.picflow.com/rbk3les5q3'),
  (6, 'I Love Hip Hop Thursdays · July 24th, 2025', 'https://skkanme.picflow.com/ijvyzn80y1'),
  (7, 'I Love Hip Hop · July 31st 2025', 'https://skkanme.picflow.com/0jd5f6picl'),
  (8, 'I Love Hip Hop Thursdays · Aug 7th, 2025', 'https://skkanme.picflow.com/g9mdga1wkn'),
  (9, 'I Love HipHop Thursdays · Aug 14th, 2025', 'https://skkanme.picflow.com/37ssb5abzt'),
  (10, 'I Love Hip Hop Thursdays · Aug 21st, 2025', 'https://skkanme.picflow.com/weh9dn54gw'),
  (11, 'I Love Hip Hop Thursdays · Aug 28th, 2025', 'https://skkanme.picflow.com/17hih25pua'),
  (12, 'I Love Hip Hop Thursdays · Sept 4th, 2025', 'https://skkanme.picflow.com/3n7z99ferm'),
  (13, 'I Love Hip Hop Thursdays · Sept 11th, 2025', 'https://skkanme.picflow.com/f0g4ab473t'),
  (14, 'I Love Hip Hop Thursdays · Sept 18th, 2025', 'https://skkanme.picflow.com/u0dqy4lsg1'),
  (15, 'I Love Hip Hop Thursdays · Sept 25th, 2025', 'https://skkanme.picflow.com/lk53tcz59i'),
  (16, 'I Love Hip Hop Thursdays · Oct 2nd, 2025', 'https://skkanme.picflow.com/pn95d2oozh'),
  (17, 'I Love Hip Hop Thursdays · Oct 9th, 2025', 'https://skkanme.picflow.com/i8si6nkaox'),
  (18, 'I Love Hip Hop · October 16th 2025', 'https://skkanme.picflow.com/3drapdkgd8'),
  (19, 'I Love Hip Hop · October 23rd, 2025', 'https://skkanme.picflow.com/3qstckp93c'),
  (20, 'I Love Hip Hop Thursdays · Nov 6th, 2025', 'https://skkanme.picflow.com/4gtKDLZeOSx1J3Jn'),
  (21, 'I Love Hip Hop Thursdays · Nov 13th, 2025', 'https://skkanme.picflow.com/0KEYt0iylH4lR7dC'),
  (22, 'I Luv Hip Hop Thursdays · Nov 20th, 2025', 'https://skkanme.picflow.com/9yZ7T76mgJ0RYt2P'),
  (23, 'I Luv Hip Hop Thursdays · Nov 27th, 2025', 'https://skkanme.picflow.com/aBV05ts5aN7D1o76'),
  (24, 'I Luv Hip Hop Thursdays · Dec 4th, 2025', 'https://skkanme.picflow.com/cORS9FXdipKIEZNa'),
  (25, 'I Luv Hip Hop Thursdays · Dec 11th, 2025', 'https://skkanme.picflow.com/hjiudDv1rKWIsIZW'),
  (26, 'I Luv Hip Hop Thursdays · Dec 18th, 2025', 'https://skkanme.picflow.com/hYAdpM4O2RE4xMwh'),
  (27, 'I Luv Hip Hop Thursdays · Jan 1st, 2026', 'https://skkanme.picflow.com/ppM22CZ3xNM7YAIg'),
  (28, 'I Luv Hip Hop Thursdays · Jan 8th, 2026', 'https://skkanme.picflow.com/DehVrER230Ck9YvT'),
  (29, 'I Luv Hip Hop Thursdays · Jan 15th, 2026', 'https://skkanme.picflow.com/NMUiIo0gJ32UuS1W'),
  (30, 'I Luv Hip Hop Thursdays · Jan 22nd, 2026', 'https://skkanme.picflow.com/KahwgzCc2wnGY5dE'),
  (31, 'I Luv Hip Hop Thursdays · Jan 29th, 2026', 'https://skkanme.picflow.com/2LPWhYsz2xljFEb7'),
  (32, 'I Luv Hip Hop Thursdays · Feb 5th, 2026', 'https://skkanme.picflow.com/3GZakjrp9l20Q1T9'),
  (33, 'I Luv Hip Hop Thursdays · Feb 12th, 2026', 'https://skkanme.picflow.com/b1UURJFYkt9cJFTe'),
  (34, 'I Luv Hip Hop Thursdays · Feb 19th, 2026', 'https://skkanme.picflow.com/60ZDBVL7idO17wti'),
  (35, 'I Luv Hip Hop Thursdays · Feb 26th, 2026', 'https://skkanme.picflow.com/B1CKWvPbKovHwjYJ'),
  (36, 'I Luv Hip Hop Thursdays · Mar 5th, 2026', 'https://skkanme.picflow.com/NmEPCLBeexhzBtbi'),
  (37, 'I Luv Hip Hop Thursdays · Mar 12th, 2026', 'https://skkanme.picflow.com/KWsfSxtE3T8Fzpx5'),
  (38, 'I Luv Hip Hop Thursdays · Mar 18th, 2026', 'https://skkanme.picflow.com/nmKcTVOz0CqH8MK9'),
  (39, 'I Luv Hip Hop Thursdays · Mar 26th, 2026', 'https://skkanme.picflow.com/p1SQdDbyclhKNRPW'),
  (40, 'I Luv Hip Hop Thursdays · Apr 2nd, 2026', 'https://skkanme.picflow.com/JvioykR4bkqL9Qlx'),
  (41, 'I Luv Hip Hop Thursdays · Apr 16th, 2026', 'https://skkanme.picflow.com/Gdw6fjRTRmv5p3NI'),
  (42, 'I Luv Hip Hop Thursdays · Apr 23rd, 2026', 'https://skkanme.picflow.com/ejMiM3Jm4ynqcxJp'),
  (43, 'I Luv Hip Hop Thursdays · Apr 30th, 2026', 'https://skkanme.picflow.com/Oe69pd5btVpn2Y0l'),
  (44, 'I Luv Hip Hop Thursdays · May 7th, 2026', 'https://skkanme.picflow.com/jBFoPnfoodgkAzxy'),
  (45, 'I Luv Hip Hop Thursdays · May 14th, 2026', 'https://skkanme.picflow.com/ibPjFmobNTLjKLKn'),
  (46, 'I Luv Hip Hop Thursdays · May 21st, 2026', 'https://skkanme.picflow.com/rFimF3X9KfBUtLNM'),
  (47, 'I Luv Hip Hop Thursdays · June 4th, 2026', 'https://skkanme.picflow.com/KeZPOEABZYBvWXRx'),
  (48, 'I Luv Hip Hop Thursdays · June 11th, 2026', 'https://skkanme.picflow.com/DGn9O1SnLJ7iXy5f'),
  (49, 'I Luv Hip Hop Thursdays · June 18th, 2026', 'https://skkanme.picflow.com/Jy8N5c2ccMyrym8e'),
  (50, 'I Luv Hip Hop Thursdays · June 25th, 2026', 'https://skkanme.picflow.com/t5Vg51ejyDDLugMH'),
  (51, 'I Luv Hip Hop Thursdays · Jul 2nd, 2026', 'https://skkanme.picflow.com/WQdnCeb02GqDYxhh'),
  (52, 'I Luv Hip Hop Thursdays · Jul 9th, 2026', 'https://skkanme.picflow.com/2wV5ooA0zcVz1FVu'),
  (53, 'I Luv Hip Hop Thursdays · Jul 16th, 2026', 'https://skkanme.picflow.com/ZID8nlNYjmr2PWTp'),
  (54, 'I Luv Hip Hop Thursdays · Jul 23rd, 2026', 'https://skkanme.picflow.com/mUbkGXQEtLrzSgac'),
  (55, 'I Luv Hip Hop Thursdays · Jul 30th, 2026', 'https://skkanme.picflow.com/MGEBEV2vYGdUQRQj'),
  (56, 'I Luv Hip Hop Thursdays · Aug 6th, 2026', 'https://skkanme.picflow.com/TcsFrMGTNCIxvmaE'),
  (57, 'I Luv Hip Hop Thursdays · Aug 13th, 2026', 'https://skkanme.picflow.com/8RgR4L2pzf7QP7in'),
  (58, 'I Luv Hip Hop Thursdays · Aug 20th, 2026', 'https://skkanme.picflow.com/130t6rEP1BJjSFOU'),
  (59, 'I Luv Hip Hop Thursdays · Aug 27th, 2026', 'https://skkanme.picflow.com/LcJsT6V7WOlReSPb'),
  (60, 'I Luv Hip Hop Thursdays · Sept 3rd, 2026', 'https://skkanme.picflow.com/G047qcdBMC5gSLXd'),
  (61, 'I Luv Hip Hop Thursdays · Sept 10th, 2026', 'https://skkanme.picflow.com/tSB0E67VEkDWBKNC'),
  (62, 'I Luv Hip Hop Thursdays · Sept 17th, 2026', 'https://skkanme.picflow.com/MWVzxy1fO1Tj6mAg'),
  (63, 'I Luv Hip Hop Thursdays · Sept 24th, 2026', 'https://skkanme.picflow.com/JauwRVMAoqWiI8Ws'),
  (64, 'I Luv Hip Hop Thursdays · Oct 1st, 2026', 'https://skkanme.picflow.com/DM7eZHZX2lMh5t3S'),
  (65, 'I Luv Hip Hop Thursdays · Oct 8th, 2026', 'https://skkanme.picflow.com/hUUfg82mY6OhPT1W'),
  (66, 'I Luv Hip Hop Thursdays · Oct 15th, 2026', 'https://skkanme.picflow.com/Oh96pIScJwC8HPRo'),
  (67, 'I Luv Hip Hop Thursdays · Oct 22nd, 2026', 'https://skkanme.picflow.com/GHH1t1nrxtvKAzFA'),
  (68, 'I Luv Hip Hop Thursdays · Oct 29th, 2026', 'https://skkanme.picflow.com/bjwLTpGcToPecKtA'),
  (69, 'I Luv Hip Hop Thursdays · Nov 5th, 2026', 'https://skkanme.picflow.com/G1KfCGG8vgOHjdcL'),
  (70, 'I Luv Hip Hop Thursdays · Nov 12th, 2026', 'https://skkanme.picflow.com/By6ai6dd3Cd3YmC4')
) albums(sort_order, title, url)
where not exists (select 1 from public.galleries g where g.gallery_url = albums.url)
order by albums.sort_order;

-- Attach only the five independently verified event/album pairs. Do not infer
-- links from near dates, generic weekly placeholders, or similar names.
with verified(event_id, event_date, album_url) as (values
  (1, date '2026-02-05', 'https://skkanme.picflow.com/3GZakjrp9l20Q1T9'),
  (2, date '2026-02-12', 'https://skkanme.picflow.com/b1UURJFYkt9cJFTe'),
  (3, date '2026-02-19', 'https://skkanme.picflow.com/60ZDBVL7idO17wti'),
  (4, date '2026-02-26', 'https://skkanme.picflow.com/B1CKWvPbKovHwjYJ'),
  (31, date '2026-08-13', 'https://skkanme.picflow.com/8RgR4L2pzf7QP7in')
)
update public.galleries g
set event_id = verified.event_id
from verified join public.events e on e.id = verified.event_id and e.event_date = verified.event_date
where g.gallery_url = verified.album_url and g.event_id is null
  and (lower(e.title) like '%ilhh%' or lower(e.title) ~ 'i (luv|love) hip[ -]?hop')
  and lower(e.title) <> 'ilhh weekly'
  and (select count(*) from public.events same_date where same_date.event_date = verified.event_date) = 1;

COMMIT;
