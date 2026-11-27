import { describe, expect, it } from 'vitest';
import {
  calculateExpectedRevenue,
  calculateOpenPipelineValue,
  calculateWeightedForecast,
  calculateWinRate,
  deriveForecastCategory,
  isClosedStage,
  stageLabel,
  stageProbability,
  validateStageTransition
} from './pipeline-calc';
import { ForecastCategory, Opportunity, OpportunityStage } from '@core/models/crm.models';

function opp(stage: OpportunityStage, amount: number): Opportunity {
  return {
    id: `id-${stage}-${amount}`,
    accountId: 'a1',
    primaryContactId: 'c1',
    name: 'Deal',
    stage,
    amount,
    closeDate: '2026-06-30',
    nextStep: '',
    leadSource: 'web',
    ownerId: 'u1',
    ownerName: 'Owner',
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
}

describe('stage metadata', () => {
  it('exposes probability, label, closed flag and forecast category per stage', () => {
    expect(stageProbability(OpportunityStage.PROSPECTING)).toBe(10);
    expect(stageProbability(OpportunityStage.CLOSED_WON)).toBe(100);
    expect(stageLabel(OpportunityStage.NEGOTIATION)).toBe('Negotiation/Review');
    expect(isClosedStage(OpportunityStage.CLOSED_WON)).toBe(true);
    expect(isClosedStage(OpportunityStage.QUALIFICATION)).toBe(false);
    expect(deriveForecastCategory(OpportunityStage.NEGOTIATION)).toBe(ForecastCategory.COMMIT);
    expect(deriveForecastCategory(OpportunityStage.CLOSED_LOST)).toBe(ForecastCategory.OMITTED);
  });
});

describe('expected revenue math', () => {
  it('multiplies amount by stage probability', () => {
    expect(calculateExpectedRevenue(10000, OpportunityStage.VALUE_PROPOSITION)).toBe(6000);
    expect(calculateExpectedRevenue(10000, OpportunityStage.CLOSED_LOST)).toBe(0);
    expect(calculateExpectedRevenue(2500, OpportunityStage.CLOSED_WON)).toBe(2500);
  });
});

describe('roll-up metrics', () => {
  it('win rate is the closed-won share of closed deals, as a 0-100 percentage', () => {
    const deals = [
      opp(OpportunityStage.CLOSED_WON, 100),
      opp(OpportunityStage.CLOSED_WON, 100),
      opp(OpportunityStage.CLOSED_LOST, 100),
      opp(OpportunityStage.PROSPECTING, 100)
    ];
    expect(calculateWinRate(deals)).toBe(67); // round(2/3 * 100)
  });

  it('win rate is zero when nothing has closed', () => {
    expect(calculateWinRate([opp(OpportunityStage.PROSPECTING, 100)])).toBe(0);
    expect(calculateWinRate([])).toBe(0);
  });

  it('weighted forecast sums amount × probability over still-open deals only', () => {
    const deals = [
      opp(OpportunityStage.PROSPECTING, 1000), // 10% => 100
      opp(OpportunityStage.CLOSED_WON, 500), // closed — excluded
      opp(OpportunityStage.CLOSED_LOST, 9999) // closed — excluded
    ];
    expect(calculateWeightedForecast(deals)).toBe(100);
  });

  it('open pipeline value counts only open stages', () => {
    const deals = [
      opp(OpportunityStage.NEGOTIATION, 1000),
      opp(OpportunityStage.PROSPECTING, 2000),
      opp(OpportunityStage.CLOSED_WON, 7000),
      opp(OpportunityStage.CLOSED_LOST, 8000)
    ];
    expect(calculateOpenPipelineValue(deals)).toBe(3000);
  });
});

describe('stage transitions', () => {
  it('accepts reopening a won deal but flags it', () => {
    const result = validateStageTransition(OpportunityStage.CLOSED_WON, OpportunityStage.NEGOTIATION);
    expect(result.valid).toBe(true);
  });

  it('accepts normal forward and backward open-stage moves', () => {
    expect(validateStageTransition(OpportunityStage.PROSPECTING, OpportunityStage.QUALIFICATION).valid).toBe(true);
    expect(validateStageTransition(OpportunityStage.NEGOTIATION, OpportunityStage.DECISION_MAKERS).valid).toBe(true);
    expect(
      validateStageTransition(OpportunityStage.QUALIFICATION, OpportunityStage.CLOSED_LOST, 'No budget').valid
    ).toBe(true);
  });

  it('treats re-selecting the current stage as a no-op', () => {
    expect(validateStageTransition(OpportunityStage.QUALIFICATION, OpportunityStage.QUALIFICATION).valid).toBe(true);
  });
});
