'use strict';

const express = require('express');
const { body, param, query } = require('express-validator');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');

const Warranty = require('../models/Warranty');
const Vehicle = require('../models/Vehicle');
const Loan = require('../models/Loan');
const { protect, restrictTo } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const {
  PLAN_CATALOG,
  TIER_CONFIG,
  calculateQuote,
  checkEligibility,
} = require('../services/warrantyPlans');

const catchAsync = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC ENDPOINTS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /api/v1/warranties/plans
 * Returns all available warranty plan types and their coverage details.
 */
router.get('/plans', (req, res) => {
  const plans = Object.entries(PLAN_CATALOG).map(([key, plan]) => ({
    id: key,
    name: plan.name,
    description: plan.description,
    coverage_systems: plan.coverage_items.map((c) => c.system),
    exclusions: plan.exclusions,
    standard_benefits: plan.standard_benefits,
    available_tiers: Object.entries(TIER_CONFIG).map(([tierKey, tier]) => ({
      id: tierKey,
      label: tier.label,
      deductible: tier.deductible,
    })),
    available_terms_months: [24, 36, 48, 60, 72, 84],
  }));

  res.status(200).json({
    status: 'success',
    results: plans.length,
    data: { plans },
  });
});

/**
 * POST /api/v1/warranties/quote
 * Get a price quote for a warranty plan without creating a contract.
 */
router.post(
  '/quote',
  [
    body('vehicle_id').isMongoId().withMessage('Invalid vehicle ID'),
    body('plan').isIn(['powertrain', 'powertrain_plus', 'bumper_to_bumper', 'exclusionary']),
    body('tier').isIn(['silver', 'gold', 'platinum']),
    body('term_months').isIn([24, 36, 48, 60, 72, 84]),
    body('mileage_limit').isInt({ min: 12000, max: 200000 }),
  ],
  validate([]),
  catchAsync(async (req, res, next) => {
    const { vehicle_id, plan, tier, term_months, mileage_limit } = req.body;

    const vehicle = await Vehicle.findById(vehicle_id).select('year mileage make model condition');
    if (!vehicle) return next(new AppError('Vehicle not found.', 404));

    const vehicleAge = new Date().getFullYear() - vehicle.year;
    const eligibility = checkEligibility(vehicleAge, vehicle.mileage, plan);

    if (!eligibility.eligible) {
      return res.status(200).json({
        status: 'success',
        data: {
          eligible: false,
          reason: eligibility.reason,
          vehicle: { year: vehicle.year, make: vehicle.make, model: vehicle.model, mileage: vehicle.mileage },
        },
      });
    }

    const quote = calculateQuote({
      plan,
      tier,
      term_months,
      mileage_limit,
      vehicle_age: vehicleAge,
      current_mileage: vehicle.mileage,
    });

    if (!quote) return next(new AppError('Could not generate quote for selected options.', 400));

    const planDetails = PLAN_CATALOG[plan];
    const tierDetails = TIER_CONFIG[tier];
    const startDate = new Date();
    const endDate = new Date(startDate);
    endDate.setMonth(endDate.getMonth() + parseInt(term_months));

    res.status(200).json({
      status: 'success',
      data: {
        eligible: true,
        vehicle: { year: vehicle.year, make: vehicle.make, model: vehicle.model, mileage: vehicle.mileage },
        quote: {
          plan,
          plan_name: planDetails.name,
          tier,
          tier_label: tierDetails.label,
          term_months,
          mileage_limit: quote.mileage_limit,
          start_date: startDate,
          end_date: endDate,
          expiration_mileage: vehicle.mileage + quote.mileage_limit,
          retail_price: quote.retail_price,
          deductible: quote.deductible,
          coverage_summary: planDetails.coverage_items.map((c) => c.system),
          benefits: planDetails.standard_benefits,
          waiting_period: { days: 30, miles: 1000 },
          disclaimer: 'Quote valid for 30 days. Final pricing subject to vehicle inspection and underwriting approval.',
        },
      },
    });
  })
);

// ─────────────────────────────────────────────────────────────────────────────
// PROTECTED ENDPOINTS — Customer
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /api/v1/warranties/purchase
 * Purchase a warranty contract.
 */
router.post(
  '/purchase',
  protect,
  [
    body('vehicle_id').isMongoId(),
    body('loan_id').optional().isMongoId(),
    body('plan').isIn(['powertrain', 'powertrain_plus', 'bumper_to_bumper', 'exclusionary']),
    body('tier').isIn(['silver', 'gold', 'platinum']),
    body('term_months').isIn([24, 36, 48, 60, 72, 84]),
    body('mileage_limit').isInt({ min: 12000, max: 200000 }),
    body('payment_method').isIn(['financed', 'cash', 'credit_card']),
    body('customer_signature').isBoolean().equals('true').withMessage('You must sign the warranty contract'),
    body('cancellation_waiver_signed').optional().isBoolean(),
  ],
  validate([]),
  catchAsync(async (req, res, next) => {
    const {
      vehicle_id, loan_id, plan, tier, term_months,
      mileage_limit, payment_method, cancellation_waiver_signed,
    } = req.body;

    const vehicle = await Vehicle.findById(vehicle_id);
    if (!vehicle) return next(new AppError('Vehicle not found.', 404));

    // If financing, verify the loan belongs to this customer
    if (loan_id) {
      const loan = await Loan.findOne({ _id: loan_id, customer: req.user._id });
      if (!loan) return next(new AppError('Loan not found or does not belong to you.', 404));
    }

    const vehicleAge = new Date().getFullYear() - vehicle.year;
    const eligibility = checkEligibility(vehicleAge, vehicle.mileage, plan);
    if (!eligibility.eligible) {
      return next(new AppError(eligibility.reason, 422));
    }

    // Prevent duplicate active warranty on same vehicle for same customer
    const existing = await Warranty.findOne({
      customer: req.user._id,
      vehicle: vehicle_id,
      status: { $in: ['pending_activation', 'active'] },
    });
    if (existing) {
      return next(new AppError('An active warranty already exists for this vehicle.', 409));
    }

    const quote = calculateQuote({
      plan, tier, term_months, mileage_limit,
      vehicle_age: vehicleAge, current_mileage: vehicle.mileage,
    });
    if (!quote) return next(new AppError('Could not calculate warranty price.', 400));

    const planDetails = PLAN_CATALOG[plan];
    const startDate = new Date();
    const endDate = new Date(startDate);
    endDate.setMonth(endDate.getMonth() + parseInt(term_months));

    const warranty = await Warranty.create({
      contract_number: `WC-${uuidv4().toUpperCase().replace(/-/g, '').slice(0, 10)}`,
      customer: req.user._id,
      vehicle: vehicle_id,
      loan: loan_id || undefined,
      plan: {
        name: plan,
        tier,
        provider: 'DealerShield Warranty Services',
        provider_phone: '1-800-555-WARRANTY',
        administrator: 'AutoProtect Administrators LLC',
      },
      terms: {
        duration_months: term_months,
        mileage_limit: quote.mileage_limit,
        start_date: startDate,
        end_date: endDate,
        start_mileage: vehicle.mileage,
        expiration_mileage: vehicle.mileage + quote.mileage_limit,
        waiting_period_days: 30,
        waiting_period_miles: 1000,
      },
      pricing: {
        retail_price: quote.retail_price,
        deductible: quote.deductible,
        included_in_financing: payment_method === 'financed',
        payment_method,
      },
      coverage: {
        items: planDetails.coverage_items,
        exclusions: planDetails.exclusions,
        ...planDetails.standard_benefits,
        transferable: true,
      },
      status: 'pending_activation',
      customer_signature: true,
      signed_at: new Date(),
      signed_ip: req.ip,
      cancellation_waiver_signed: cancellation_waiver_signed || false,
    });

    logger.info(`Warranty purchased: ${warranty.contract_number} by ${req.user.email}`);

    res.status(201).json({
      status: 'success',
      message: 'Warranty contract created successfully.',
      data: {
        contract_number: warranty.contract_number,
        plan: planDetails.name,
        tier,
        retail_price: quote.retail_price,
        deductible: quote.deductible,
        start_date: startDate,
        end_date: endDate,
        mileage_limit: quote.mileage_limit,
        expiration_mileage: vehicle.mileage + quote.mileage_limit,
        status: warranty.status,
        provider_phone: warranty.plan.provider_phone,
        next_steps: [
          'Your warranty will be activated within 1 business day',
          `Keep your contract number on file: ${warranty.contract_number}`,
          'To file a claim, visit any licensed repair facility and call the provider number',
        ],
      },
    });
  })
);

/**
 * GET /api/v1/warranties/my-warranties
 * List all warranties for the authenticated customer.
 */
router.get(
  '/my-warranties',
  protect,
  catchAsync(async (req, res) => {
    const warranties = await Warranty.find({ customer: req.user._id })
      .populate('vehicle', 'make model year vin mileage')
      .sort({ createdAt: -1 })
      .select('-coverage.items -__v');

    res.status(200).json({
      status: 'success',
      results: warranties.length,
      data: { warranties },
    });
  })
);

/**
 * GET /api/v1/warranties/:contract_number
 * Get full warranty details including coverage.
 */
router.get(
  '/:contract_number',
  protect,
  catchAsync(async (req, res, next) => {
    const filter = { contract_number: req.params.contract_number.toUpperCase() };
    if (!['admin', 'finance', 'sales'].includes(req.user.role)) {
      filter.customer = req.user._id;
    }

    const warranty = await Warranty.findOne(filter)
      .populate('vehicle', 'make model year vin mileage trim')
      .populate('customer', 'first_name last_name email phone')
      .select('-__v');

    if (!warranty) return next(new AppError('Warranty contract not found.', 404));

    res.status(200).json({
      status: 'success',
      data: { warranty },
    });
  })
);

// ─────────────────────────────────────────────────────────────────────────────
// CLAIMS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /api/v1/warranties/:contract_number/claims
 * File a new warranty claim.
 */
router.post(
  '/:contract_number/claims',
  protect,
  [
    body('repair_facility.name').trim().notEmpty().withMessage('Repair facility name is required'),
    body('repair_facility.phone').isMobilePhone().withMessage('Valid facility phone is required'),
    body('repair_facility.address').trim().notEmpty(),
    body('repair_facility.repair_order_number').optional().trim(),
    body('complaint').trim().notEmpty().isLength({ min: 20, max: 1000 })
      .withMessage('Please describe the issue (20-1000 characters)'),
    body('current_mileage').isInt({ min: 0 }).withMessage('Current mileage is required'),
    body('covered_components').isArray({ min: 1 }).withMessage('Specify at least one component'),
  ],
  validate([]),
  catchAsync(async (req, res, next) => {
    const { repair_facility, complaint, current_mileage, covered_components } = req.body;

    const filter = { contract_number: req.params.contract_number.toUpperCase() };
    if (req.user.role === 'customer') filter.customer = req.user._id;

    const warranty = await Warranty.findOne(filter);
    if (!warranty) return next(new AppError('Warranty contract not found.', 404));
    if (warranty.status !== 'active') {
      return next(new AppError(`Cannot file claim on a warranty with status: ${warranty.status}.`, 422));
    }

    // Mileage check
    if (current_mileage > warranty.terms.expiration_mileage) {
      return next(new AppError(
        `Warranty has expired. Mileage limit of ${warranty.terms.expiration_mileage.toLocaleString()} miles exceeded.`, 422
      ));
    }

    // Waiting period check
    if (warranty.isInWaitingPeriod(current_mileage)) {
      const waitEnd = new Date(warranty.terms.start_date);
      waitEnd.setDate(waitEnd.getDate() + warranty.terms.waiting_period_days);
      return next(new AppError(
        `Warranty is in waiting period. Claims accepted after ${waitEnd.toDateString()} AND after ${(warranty.terms.start_mileage + warranty.terms.waiting_period_miles).toLocaleString()} miles.`,
        422
      ));
    }

    const claimNumber = `CLM-${uuidv4().toUpperCase().replace(/-/g, '').slice(0, 8)}`;
    const claim = {
      claim_number: claimNumber,
      repair_facility,
      complaint,
      covered_components,
      status: 'submitted',
      deductible_applied: warranty.pricing.deductible.amount,
    };

    warranty.claims.push(claim);
    warranty.claims_count += 1;
    await warranty.save();

    logger.info(`Warranty claim filed: ${claimNumber} on contract ${warranty.contract_number}`);

    res.status(201).json({
      status: 'success',
      message: 'Claim submitted successfully.',
      data: {
        claim_number: claimNumber,
        contract_number: warranty.contract_number,
        status: 'submitted',
        deductible: warranty.pricing.deductible.amount,
        provider_phone: warranty.plan.provider_phone,
        instructions: [
          `Claim number: ${claimNumber} — provide this to your repair facility`,
          `Call ${warranty.plan.provider_phone} to authorize repairs BEFORE work begins`,
          'Do NOT authorize repairs without prior approval — unauthorized repairs may not be covered',
          'Rental car coverage: ' + (warranty.coverage.rental_car ? `Yes, up to $${warranty.coverage.rental_daily_limit}/day` : 'Not included in this plan'),
        ],
      },
    });
  })
);

/**
 * GET /api/v1/warranties/:contract_number/claims
 * List all claims on a warranty.
 */
router.get(
  '/:contract_number/claims',
  protect,
  catchAsync(async (req, res, next) => {
    const filter = { contract_number: req.params.contract_number.toUpperCase() };
    if (req.user.role === 'customer') filter.customer = req.user._id;

    const warranty = await Warranty.findOne(filter).select('contract_number claims claims_count total_claims_paid plan.provider_phone');
    if (!warranty) return next(new AppError('Warranty contract not found.', 404));

    res.status(200).json({
      status: 'success',
      results: warranty.claims.length,
      data: {
        contract_number: warranty.contract_number,
        claims_count: warranty.claims_count,
        total_claims_paid: warranty.total_claims_paid,
        claims: warranty.claims,
      },
    });
  })
);

/**
 * PATCH /api/v1/warranties/:contract_number/claims/:claim_number
 * Update a claim decision (finance/admin only).
 */
router.patch(
  '/:contract_number/claims/:claim_number',
  protect,
  restrictTo('finance', 'admin'),
  [
    body('status').isIn(['under_review', 'approved', 'partially_approved', 'denied', 'paid']),
    body('approved_amount').optional().isFloat({ min: 0 }),
    body('diagnosis').optional().trim(),
    body('adjuster_notes').optional().trim().isLength({ max: 1000 }),
    body('denial_reason').optional().trim(),
  ],
  validate([]),
  catchAsync(async (req, res, next) => {
    const warranty = await Warranty.findOne({
      contract_number: req.params.contract_number.toUpperCase(),
    });
    if (!warranty) return next(new AppError('Warranty not found.', 404));

    const claim = warranty.claims.find(
      (c) => c.claim_number === req.params.claim_number.toUpperCase()
    );
    if (!claim) return next(new AppError('Claim not found.', 404));

    const { status, approved_amount, diagnosis, adjuster_notes, denial_reason } = req.body;

    claim.status = status;
    if (diagnosis) claim.diagnosis = diagnosis;
    if (adjuster_notes) claim.adjuster_notes = adjuster_notes;
    if (denial_reason) claim.denial_reason = denial_reason;
    if (approved_amount !== undefined) {
      claim.approved_amount = approved_amount;
      claim.paid_amount = Math.max(0, approved_amount - warranty.pricing.deductible.amount);
    }
    if (status === 'paid') {
      claim.resolved_date = new Date();
      warranty.total_claims_paid += claim.paid_amount || 0;
    }

    await warranty.save();

    logger.info(`Claim ${claim.claim_number} updated to ${status} by ${req.user.email}`);

    res.status(200).json({
      status: 'success',
      data: { claim },
    });
  })
);

// ─────────────────────────────────────────────────────────────────────────────
// CANCELLATION & ADMIN
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /api/v1/warranties/:contract_number/cancel
 * Request warranty cancellation with pro-rated refund calculation.
 */
router.post(
  '/:contract_number/cancel',
  protect,
  [
    body('reason').trim().notEmpty().isLength({ min: 10, max: 500 }),
    body('current_mileage').isInt({ min: 0 }),
  ],
  validate([]),
  catchAsync(async (req, res, next) => {
    const filter = { contract_number: req.params.contract_number.toUpperCase() };
    if (req.user.role === 'customer') filter.customer = req.user._id;

    const warranty = await Warranty.findOne(filter);
    if (!warranty) return next(new AppError('Warranty not found.', 404));
    if (!['pending_activation', 'active'].includes(warranty.status)) {
      return next(new AppError(`Cannot cancel a warranty with status: ${warranty.status}.`, 422));
    }

    const { reason, current_mileage } = req.body;
    const refundAmount = warranty.calculateCancellationRefund(current_mileage);

    warranty.status = 'cancelled';
    warranty.cancellation = {
      requested_date: new Date(),
      effective_date: new Date(),
      reason,
      refund_amount: refundAmount,
      pro_rated: true,
    };
    await warranty.save();

    logger.info(`Warranty ${warranty.contract_number} cancelled by ${req.user.email}. Refund: $${refundAmount}`);

    res.status(200).json({
      status: 'success',
      message: 'Warranty cancellation processed.',
      data: {
        contract_number: warranty.contract_number,
        cancellation_effective: new Date(),
        estimated_refund: refundAmount,
        refund_note: warranty.pricing.included_in_financing
          ? 'Refund will be applied to your loan balance within 5-7 business days.'
          : 'Refund will be processed to your original payment method within 5-7 business days.',
      },
    });
  })
);

/**
 * PATCH /api/v1/warranties/:contract_number/activate
 * Activate a pending warranty (admin/sales).
 */
router.patch(
  '/:contract_number/activate',
  protect,
  restrictTo('admin', 'sales', 'finance'),
  catchAsync(async (req, res, next) => {
    const warranty = await Warranty.findOne({
      contract_number: req.params.contract_number.toUpperCase(),
      status: 'pending_activation',
    });
    if (!warranty) return next(new AppError('Pending warranty not found.', 404));

    warranty.status = 'active';
    await warranty.save();

    logger.info(`Warranty ${warranty.contract_number} activated by ${req.user.email}`);

    res.status(200).json({
      status: 'success',
      message: 'Warranty activated.',
      data: { contract_number: warranty.contract_number, status: 'active' },
    });
  })
);

/**
 * GET /api/v1/warranties  (admin/finance only)
 * List all warranties with optional filters.
 */
router.get(
  '/',
  protect,
  restrictTo('admin', 'finance', 'sales'),
  [
    query('status').optional().isIn(['pending_activation', 'active', 'expired', 'cancelled', 'transferred']),
    query('plan').optional().isIn(['powertrain', 'powertrain_plus', 'bumper_to_bumper', 'exclusionary']),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
  ],
  validate([]),
  catchAsync(async (req, res) => {
    const { status, plan, page = 1, limit = 25 } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (plan) filter['plan.name'] = plan;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const [warranties, total] = await Promise.all([
      Warranty.find(filter)
        .populate('vehicle', 'make model year vin')
        .populate('customer', 'first_name last_name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .select('-coverage.items -claims -__v'),
      Warranty.countDocuments(filter),
    ]);

    res.status(200).json({
      status: 'success',
      results: warranties.length,
      pagination: { total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) },
      data: { warranties },
    });
  })
);

module.exports = router;
