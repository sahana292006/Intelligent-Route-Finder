import deliveryRider from '../../assets/delivery-rider.jpg'
import './JourneyIllustration.css'

/**
 * Decorative delivery artwork for the planner: a rider on a scooter beside a
 * city route map, pins, parcels and warm city light. Pure presentation — no
 * map data, no coordinates, no logic.
 */
export default function JourneyIllustration() {
  return (
    <div className="journey-art">
      <img
        className="journey-art__img"
        src={deliveryRider}
        alt="A delivery rider on a yellow scooter beside a city map with orange route pins and stacked delivery parcels."
      />
      <span className="journey-art__shade" aria-hidden="true" />
    </div>
  )
}
