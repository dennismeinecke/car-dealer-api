'use strict';

const mongoose = require('mongoose');

// ─── Coverage Item Sub-Schema ─────────────────────────────────────────────────
const coverageItemSchema = new mongoose.Schema({
  system: {
    type: String,
    required: true,
    enum: [
      'engine',
      'transmission',
      'drivetrain',
      'electrical',
      'air_conditioning',
      'heating',
      'fuel_system',
      'steering',
      'brakes',
      'suspension',
      'seals_gaskets',
      'high_tech_electronics',
      'turbo_supercharger',
      'hybrid_ev_components',
    ],
  },
  description: { type: String, required: true },
  covered: { type: Boolean, default: true },
}, { _id: false });

// ─── Claim Sub-Schema ─────────────────────────────────────────────────────────
const claimSchema = new mongoose.Schema({
  claim_number: { type: String, required: true, unique: true },
  filed_date: { type: Date, default: Date.now },
  repair_facility: {
    name: String,
    address: String,
    phone: String,
    repair_order_number: String,
  },
  complaint: { type: String, required: true, maxlength: 1000 },
  diagnosis: String,
  covered_components: [String],
  excluded_components: [String],
  status: {
    type: String,
    enum: ['submitted', 'under_review', 'approved', 'partially_approved', 'denied', 'paid'],
    default: 'submitted',
  },
  approved_amount: { type: Number, min: 0 },
  deductible_applied: { type: Number, min: 0, default: 0 },
  paid_amount: { type: Number, min: 0 },
  denial_reason: String,
  adjuster_notes: String,
  resolved_date: Date,
  documents: [{
    name: String,
    url: String,
    uploaded_at: { type: Date, default: Date.now },
  }],
}, { timestamps: true });

// ─── Main Warranty Schema ─────────────────────────────────────────────────────
const warrantySchema = new mongoose.Schema({
  contract_number: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    uppercase: true,
  },

  // Parties
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  vehicle: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vehicle',
    required: true,
  },
  loan: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Loan',
  },

  // Plan Details
  plan: {
    name: {
      type: String,
      required: true,
      enum: ['powertrain', 'powertrain_plus', 'bumper_to_bumper', 'exclusionary'],
    },
    tier: {
      type: String,
      enum: ['silver', 'gold', 'platinum'],
      required: true,
    },
    provider: {
      type: String,
      required: true,
      trim: true,
    },
    provider_phone: String,
    administrator: String,
  },

  // Duration & Mileage
  terms: {
    duration_months: {
      type: Number,
      required: true,
      enum: [12, 24, 36, 48, 60, 72, 84],
    },
    mileage_limit: {
      type: Number,
      required: true,
      min: 0,
    },
    start_date: { type: Date, required: true },
    end_date: { type: Date, required: true },
    start_mileage: { type: Number, required: true, min: 0 },
    expiration_mileage: { type: Number, required: true },
    waiting_period_days: { type: Number, default: 30 },
    waiting_period_miles: { type: Number, default: 1000 },
  },

  // Pricing
  pricing: {
    retail_price: { type: Number, required: true, min: 0 },
    dealer_cost: { type: Number, min: 0 },
    deductible: {
      amount: { type: Number, required: true, min: 0 },
      type: {
        type: String,
        enum: ['per_visit', 'per_component', 'disappearing', 'zero'],
        default: 'per_visit',
      },
    },
    included_in_financing: { type: Boolean, default: false },
    payment_method: {
      type: String,
      enum: ['financed', 'cash', 'credit_card'],
    },
  },

  // Coverage
  coverage: {
    items: [coverageItemSchema],
    exclusions: [String],
    rental_car: { type: Boolean, default: false },
    rental_daily_limit: { type: Number, default: 0 },
    towing: { type: Boolean, default: false },
    towing_limit: { type: Number, default: 0 },
    roadside_assistance: { type: Boolean, default: false },
    trip_interruption: { type: Boolean, default: false },
    trip_interruption_limit: { type: Number, default: 0 },
    transferable: { type: Boolean, default: true },
  },

  // Claims
  claims: [claimSchema],
  total_claims_paid: { type: Number, default: 0 },
  claims_count: { type: Number, default: 0 },

  // Status
  status: {
    type: String,
    enum: ['pending_activation', 'active', 'expired', 'cancelled', 'transferred'],
    default: 'pending_activation',
  },
  cancellation: {
    requested_date: Date,
    effective_date: Date,
    reason: String,
    refund_amount: Number,
    pro_rated: Boolean,
  },

  // Consent & audit
  customer_signature: { type: Boolean, default: false },
  signed_at: Date,
  signed_ip: String,
  cancellation_waiver_signed: { type: Boolean, default: false },
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
});

// ─── Indexes ──────────────────────────────────────────────────────────────────
warrantySchema.index({ customer: 1, status: 1 });
warrantySchema.index({ contract_number: 1 });
warrantySchema.index({ vehicle: 1 });
warrantySchema.index({ 'terms.end_date': 1 });

// ─── Virtuals ─────────────────────────────────────────────────────────────────
warrantySchema.virtual('is_active').get(function () {
  const now = new Date();
  return (
    this.status === 'active' &&
    now >= this.terms.start_date &&
    now <= this.terms.end_date
  );
});

warrantySchema.virtual('days_remaining').get(function () {
  if (this.status !== 'active') return 0;
  const diff = this.terms.end_date - new Date();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
});

// ─── Methods ──────────────────────────────────────────────────────────────────

// Calculate pro-rated cancellation refund
warrantySchema.methods.calculateCancellationRefund = function (currentMileage) {
  if (this.status !== 'active') return 0;

  const totalDays = (this.terms.end_date - this.terms.start_date) / (1000 * 60 * 60 * 24);
  const usedDays = (new Date() - this.terms.start_date) / (1000 * 60 * 60 * 24);
  const remainingRatio = Math.max(0, (totalDays - usedDays) / totalDays);

  // Deduct claims paid from refund
  const grossRefund = this.pricing.retail_price * remainingRatio;
  const netRefund = Math.max(0, grossRefund - this.total_claims_paid);

  return parseFloat(netRefund.toFixed(2));
};

// Check if warranty is within waiting period
warrantySchema.methods.isInWaitingPeriod = function (currentMileage) {
  const waitEnd = new Date(this.terms.start_date);
  waitEnd.setDate(waitEnd.getDate() + this.terms.waiting_period_days);
  const mileageWaitMet = (currentMileage - this.terms.start_mileage) >= this.terms.waiting_period_miles;
  const dateWaitMet = new Date() >= waitEnd;
  return !(mileageWaitMet && dateWaitMet);
};

module.exports = mongoose.model('Warranty', warrantySchema);
