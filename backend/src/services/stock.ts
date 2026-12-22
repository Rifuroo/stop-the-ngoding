// Available kg for a harvest lot: its volume minus whatever reserved or consumed reservations hold.
// Queries reusing this fragment must alias harvest_lots as `lot`.
export const LOT_AVAILABLE_KG = `lot.volume_kg - coalesce(
  (
    select sum(reservation.volume_kg)
    from stock_reservations reservation
    where reservation.harvest_lot_id = lot.id
      and reservation.status in ('reserved', 'consumed')
  ),
  0
)`
