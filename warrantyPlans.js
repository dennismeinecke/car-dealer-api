'use strict';

/**
 * Warranty Plan Catalog
 * Defines available plans, their coverage, pricing logic, and eligibility rules.
 * In production, this data would typically come from a database or provider API.
 */

const PLAN_CATALOG = {
  powertrain: {
    name: 'Powertrain Protection',
    description: 'Covers the core mechanical systems that make the car move.',
    coverage_items: [
      { system: 'engine', description: 'All internally lubricated engine parts, cylinder block, heads, timing components', covered: true },
      { system: 'transmission', description: 'All internally lubricated transmission parts, torque converter, transfer case', covered: true },
      { system: 'drivetrain', description: 'Drive axles, CV joints, driveshafts, differential', covered: true },
      { system: 'seals_gaskets', description: 'Seals and gaskets for covered components only', covered: true },
    ],
    exclusions: [
      'Wear items (brakes, tires, filters, belts, wiper blades)',
      'Electrical and electronic components',
      'Air conditioning and heating',
      'Cosmetic damage',
      'Pre-existing conditions',
      'Damage from overheating due to lack of coolant',
    ],
    standard_benefits: {
      rental_car: false,
      towing: true,
      towing_limit: 100,
      roadside_assistance: false,
      trip_interruption: false,
    },
  },

  powertrain_plus: {
    name: 'Powertrain Plus',
    description: 'Powertrain coverage expanded with electrical and A/C systems.',
    coverage_items: [
      { system: 'engine', description: 'All internally lubricated engine parts', covered: true },
      { system: 'transmission', description: 'All internally lubricated transmission parts, torque converter', covered: true },
      { system: 'drivetrain', description: 'Drive axles, CV joints, driveshafts, differential', covered: true },
      { system: 'electrical', description: 'Alternator, starter motor, wiring harness (factory original)', covered: true },
      { system: 'air_conditioning', description: 'Compressor, condenser, evaporator, expansion valve', covered: true },
      { system: 'fuel_system', description: 'Fuel pump, injectors, fuel pressure regulator', covered: true },
      { system: 'seals_gaskets', description: 'Seals and gaskets for all covered components', covered: true },
    ],
    exclusions: [
      'Wear items (brakes, tires, filters, belts)',
      'Body, paint, glass',
      'Navigation and infotainment screens',
      'Sensors and cameras',
      'Pre-existing conditions',
    ],
    standard_benefits: {
      rental_car: true,
      rental_daily_limit: 35,
      towing: true,
      towing_limit: 150,
      roadside_assistance: true,
      trip_interruption: false,
    },
  },

  bumper_to_bumper: {
    name: 'Bumper-to-Bumper',
    description: 'Near-comprehensive coverage for virtually all mechanical and electrical components.',
    coverage_items: [
      { system: 'engine', description: 'All engine components', covered: true },
      { system: 'transmission', description: 'All transmission and transfer case components', covered: true },
      { system: 'drivetrain', description: 'Complete drivetrain', covered: true },
      { system: 'electrical', description: 'All electrical components including sensors, modules', covered: true },
      { system: 'air_conditioning', description: 'Complete A/C system', covered: true },
      { system: 'heating', description: 'Heater core, blower motor, controls', covered: true },
      { system: 'fuel_system', description: 'Complete fuel delivery system', covered: true },
      { system: 'steering', description: 'Power steering pump, rack, gear, column', covered: true },
      { system: 'brakes', description: 'Master cylinder, calipers, wheel cylinders, ABS module', covered: true },
      { system: 'suspension', description: 'Control arms, ball joints, struts, shocks', covered: true },
      { system: 'high_tech_electronics', description: 'Navigation, backup camera, infotainment systems', covered: true },
      { system: 'seals_gaskets', description: 'All seals and gaskets', covered: true },
    ],
    exclusions: [
      'Maintenance items (filters, spark plugs, fluids, belts)',
      'Tires and wheels',
      'Body panels, paint, glass, trim',
      'Upholstery and interior trim',
      'Damage from accidents, misuse, or neglect',
    ],
    standard_benefits: {
      rental_car: true,
      rental_daily_limit: 45,
      towing: true,
      towing_limit: 200,
      roadside_assistance: true,
      trip_interruption: true,
      trip_interruption_limit: 150,
    },
  },

  exclusionary: {
    name: 'Exclusionary (Stated Exclusion)',
    description: 'Covers everything EXCEPT what is specifically listed as excluded. Our most comprehensive option.',
    coverage_items: [
      { system: 'engine', description: 'All engine components', covered: true },
      { system: 'transmission', description: 'All transmission components', covered: true },
      { system: 'drivetrain', description: 'Complete drivetrain', covered: true },
      { system: 'electrical', description: 'All electrical and electronic systems', covered: true },
      { system: 'air_conditioning', description: 'Complete A/C and climate system', covered: true },
      { system: 'heating', description: 'Complete heating system', covered: true },
      { system: 'fuel_system', description: 'Complete fuel system', covered: true },
      { system: 'steering', description: 'All steering components', covered: true },
      { system: 'brakes', description: 'All brake system components', covered: true },
      { system: 'suspension', description: 'All suspension components', covered: true },
      { system: 'high_tech_electronics', description: 'All factory-installed electronics', covered: true },
      { system: 'turbo_supercharger', description: 'Turbocharger / supercharger assemblies', covered: true },
      { system: 'hybrid_ev_components', description: 'Hybrid battery, inverter, electric motor (if applicable)', covered: true },
      { system: 'seals_gaskets', description: 'All seals and gaskets', covered: true },
    ],
    exclusions: [
      'Scheduled maintenance items (oil, filters, fluids, spark plugs, belts, hoses)',
      'Tires, wheels, and wheel bearings',
      'Body panels, frame, paint, glass',
      'Interior trim and upholstery',
      'Catalytic converters (emissions warranty only)',
      'Damage caused by accidents, fire, theft, flood, or vandalism',
      'Modifications or aftermarket parts',
    ],
    standard_benefits: {
      rental_car: true,
      rental_daily_limit: 50,
      towing: true,
      towing_limit: 250,
      roadside_assistance: true,
      trip_interruption: true,
      trip_interruption_limit: 200,
    },
  },
};

// ─── Tier Multipliers ─────────────────────────────────────────────────────────
const TIER_CONFIG = {
  silver: {
    price_multiplier: 0.80,
    deductible: { amount: 200, type: 'per_visit' },
    label: 'Silver',
  },
  gold: {
    price_multiplier: 1.00,
    deductible: { amount: 100, type: 'per_visit' },
    label: 'Gold',
  },
  platinum: {
    price_multiplier: 1.25,
    deductible: { amount: 0, type: 'zero' },
    label: 'Platinum',
  },
};

// ─── Base Price Matrix (plan × term × mileage) ───────────────────────────────
// In production, these would come from provider rate tables
const BASE_PRICES = {
  powertrain: {
    24: { 24000: 600, 30000: 700, 36000: 800 },
    36: { 36000: 900, 45000: 1050, 54000: 1200 },
    48: { 48000: 1200, 60000: 1400, 72000: 1600 },
    60: { 60000: 1500, 75000: 1750, 90000: 2000 },
    72: { 72000: 1800, 90000: 2100, 108000: 2400 },
    84: { 84000: 2100, 105000: 2450, 126000: 2800 },
  },
  powertrain_plus: {
    24: { 24000: 950, 30000: 1100, 36000: 1250 },
    36: { 36000: 1400, 45000: 1650, 54000: 1900 },
    48: { 48000: 1850, 60000: 2200, 72000: 2550 },
    60: { 60000: 2300, 75000: 2700, 90000: 3150 },
    72: { 72000: 2750, 90000: 3200, 108000: 3700 },
    84: { 84000: 3200, 105000: 3750, 126000: 4350 },
  },
  bumper_to_bumper: {
    24: { 24000: 1400, 30000: 1600, 36000: 1850 },
    36: { 36000: 2100, 45000: 2400, 54000: 2750 },
    48: { 48000: 2750, 60000: 3200, 72000: 3700 },
    60: { 60000: 3400, 75000: 3950, 90000: 4550 },
    72: { 72000: 4100, 90000: 4750, 108000: 5500 },
    84: { 84000: 4800, 105000: 5600, 126000: 6500 },
  },
  exclusionary: {
    24: { 24000: 1750, 30000: 2000, 36000: 2300 },
    36: { 36000: 2600, 45000: 3000, 54000: 3450 },
    48: { 48000: 3400, 60000: 3950, 72000: 4550 },
    60: { 60000: 4200, 75000: 4900, 90000: 5700 },
    72: { 72000: 5100, 90000: 5950, 108000: 6900 },
    84: { 84000: 5950, 105000: 6950, 126000: 8100 },
  },
};

// ─── Vehicle Age/Mileage Adjustments ─────────────────────────────────────────
const getVehicleRiskMultiplier = (vehicleAge, currentMileage) => {
  let multiplier = 1.0;
  if (vehicleAge > 10) multiplier += 0.35;
  else if (vehicleAge > 7) multiplier += 0.20;
  else if (vehicleAge > 5) multiplier += 0.10;

  if (currentMileage > 100000) multiplier += 0.30;
  else if (currentMileage > 75000) multiplier += 0.15;
  else if (currentMileage > 50000) multiplier += 0.05;

  return multiplier;
};

// ─── Get closest mileage tier ─────────────────────────────────────────────────
const getClosestMileageTier = (planPrices, requestedMiles) => {
  const tiers = Object.keys(planPrices).map(Number).sort((a, b) => a - b);
  return tiers.find((t) => t >= requestedMiles) || tiers[tiers.length - 1];
};

// ─── Quote Calculator ─────────────────────────────────────────────────────────
const calculateQuote = ({ plan, tier, term_months, mileage_limit, vehicle_age, current_mileage }) => {
  const planPrices = BASE_PRICES[plan]?.[term_months];
  if (!planPrices) return null;

  const mileageTier = getClosestMileageTier(planPrices, mileage_limit);
  const basePrice = planPrices[mileageTier];
  const riskMultiplier = getVehicleRiskMultiplier(vehicle_age, current_mileage);
  const tierConfig = TIER_CONFIG[tier];

  const retail_price = Math.round(basePrice * riskMultiplier * tierConfig.price_multiplier);

  return {
    retail_price,
    deductible: tierConfig.deductible,
    mileage_limit: mileageTier,
  };
};

// ─── Eligibility Check ────────────────────────────────────────────────────────
const checkEligibility = (vehicle_age, current_mileage, plan) => {
  const maxAge = plan === 'exclusionary' ? 10 : 15;
  const maxMileage = plan === 'exclusionary' ? 100000 : 150000;

  if (vehicle_age > maxAge) {
    return { eligible: false, reason: `Vehicle must be ${maxAge} years old or newer for the ${plan} plan.` };
  }
  if (current_mileage > maxMileage) {
    return { eligible: false, reason: `Vehicle mileage must be under ${maxMileage.toLocaleString()} miles for the ${plan} plan.` };
  }
  return { eligible: true };
};

module.exports = {
  PLAN_CATALOG,
  TIER_CONFIG,
  calculateQuote,
  checkEligibility,
};
