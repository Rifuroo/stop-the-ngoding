alter table buyers
  add column latitude double precision,
  add column longitude double precision;

-- Backfill legacy catalogue rows from their city so the columns can be required.
update buyers
set latitude = case city
    when 'Jakarta Selatan' then -6.2615
    when 'Jakarta Timur' then -6.2760
    when 'Bogor Tengah' then -6.5950
    when 'Depok' then -6.4025
    when 'Jakarta Barat' then -6.1683
  end,
  longitude = case city
    when 'Jakarta Selatan' then 106.8106
    when 'Jakarta Timur' then 106.8720
    when 'Bogor Tengah' then 106.8166
    when 'Depok' then 106.7942
    when 'Jakarta Barat' then 106.7588
  end;

alter table buyers
  alter column latitude set not null,
  alter column longitude set not null,
  drop column coords_x,
  drop column coords_y;
