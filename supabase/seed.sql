insert into public.classes (name, display_order)
values ('JHS 1', 1), ('JHS 2', 2), ('JHS 3', 3)
on conflict (name) do update
set display_order = excluded.display_order;

insert into public.subjects (code, name)
values
  ('MAT', 'Mathematics'),
  ('ENG', 'English Language'),
  ('SCI', 'Science (Integrated Science)'),
  ('SST', 'Social Studies'),
  ('COM', 'Computing (formerly ICT)'),
  ('CAT', 'Career Technology'),
  ('CAD', 'Creative Arts and Design'),
  ('RME', 'Religious and Moral Education'),
  ('GHL', 'Ghanaian Language')
on conflict (code) do update
set name = excluded.name;

insert into public.school_settings (id, school_name)
values ('school', 'Barekuma D/A JHS')
on conflict (id) do nothing;
