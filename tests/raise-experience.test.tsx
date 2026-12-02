// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RaiseDialog } from '../src/components/RaiseDialog';
import type { LegalActions } from '../shared/types';
beforeEach(() => { HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; });
afterEach(cleanup);
it('shows real preset amounts and never silently turns a 3 BB choice into a higher raise', () => {
  const confirm = vi.fn();
  const legal = { minRaiseTo: 100, maxRaiseTo: 500, toCall: 30 } as LegalActions;
  render(<RaiseDialog legal={legal} committed={20} stack={500} bigBlind={20} pot={100} currentBet={50} preflop onConfirm={confirm} onClose={vi.fn()} />);
  const three = screen.getByRole('button', { name: '3 BB' }) as HTMLButtonElement;
  expect(three.disabled).toBe(true); expect(three.textContent).toContain('60');
  fireEvent.click(three); expect((screen.getByRole('textbox', { name: '加注金额' }) as HTMLInputElement).value).toBe('100');
  const input = screen.getByRole('textbox', { name: '加注金额' });
  fireEvent.change(input, { target: { value: '80' } }); fireEvent.submit(input.closest('form')!); expect(confirm).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '160' } }); fireEvent.submit(input.closest('form')!); expect(confirm).toHaveBeenCalledWith(160);
});
