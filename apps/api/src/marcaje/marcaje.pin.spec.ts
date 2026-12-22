import { bulkPinProblem, initialPinFromRun, pinAuthMethod, runPinAllowed } from './marcaje.rules';

describe('PIN inicial', () => {
  it('son los 6 primeros dígitos del RUN, sin el dígito verificador', () => {
    expect(initialPinFromRun('12.345.678-5')).toBe('123456');
    expect(initialPinFromRun('9345678-K')).toBe('934567');
    expect(initialPinFromRun('7654321-0')).toBe('765432');
  });
  it('no se arma con un RUN demasiado corto', () => {
    expect(initialPinFromRun('12345-6')).toBeNull();
    expect(initialPinFromRun('')).toBeNull();
  });
  it('solo se permite fuera de producción', () => {
    expect(runPinAllowed('qa')).toBe(true);
    expect(runPinAllowed('development')).toBe(true);
    expect(runPinAllowed('production')).toBe(false);
  });
  it('en QA acepta un PIN que es parte del RUN; en producción lo rechaza', () => {
    expect(bulkPinProblem('483921', '14.839.213-7', 'qa')).toBeNull();
    expect(bulkPinProblem('148392', '14.839.213-7', 'qa')).toBeNull();
    expect(bulkPinProblem('148392', '14.839.213-7', 'production')).toMatch(/RUN/);
  });
  it('siempre rechaza lo que no son 6 números, repetidos o secuencias', () => {
    for (const env of ['qa', 'production']) {
      expect(bulkPinProblem('12345', '14.839.213-7', env)).toBeTruthy();
      expect(bulkPinProblem('111111', '14.839.213-7', env)).toBeTruthy();
      expect(bulkPinProblem('123456', '14.839.213-7', env)).toBeTruthy();
      expect(bulkPinProblem('abc123', '14.839.213-7', env)).toBeTruthy();
    }
  });
  it('la marca con PIN inicial queda identificada', () => {
    expect(pinAuthMethod(true)).toBe('pin-inicial');
    expect(pinAuthMethod(false)).toBe('pin');
  });
});