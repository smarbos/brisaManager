import { departureDay, formatCheckOutForPeople } from './late-check-out';

describe('late check-out helpers', () => {
  const checkOut = new Date('2026-12-07T00:00:00.000Z');

  describe('formatCheckOutForPeople', () => {
    it('is the plain date without a late check-out', () => {
      expect(formatCheckOutForPeople(checkOut, null)).toBe('07/12/2026');
      expect(formatCheckOutForPeople(checkOut, undefined)).toBe('07/12/2026');
    });

    it('gives the late check-out day and time, the next day or the same day', () => {
      expect(formatCheckOutForPeople(checkOut, new Date('2026-12-08T15:00:00.000Z'))).toBe(
        '08/12/2026 a las 15:00 (late check-out)',
      );
      expect(formatCheckOutForPeople(checkOut, new Date('2026-12-07T18:30:00.000Z'))).toBe(
        '07/12/2026 a las 18:30 (late check-out)',
      );
    });

    it('ignores a stale late check-out from before checkOut', () => {
      expect(formatCheckOutForPeople(checkOut, new Date('2026-12-05T15:00:00.000Z'))).toBe('07/12/2026');
    });
  });

  describe('departureDay', () => {
    it('is the late check-out day when it is later, else checkOut', () => {
      expect(departureDay(checkOut, new Date('2026-12-08T15:00:00.000Z'))).toEqual(
        new Date('2026-12-08T00:00:00.000Z'),
      );
      expect(departureDay(checkOut, new Date('2026-12-07T15:00:00.000Z'))).toEqual(checkOut);
      expect(departureDay(checkOut, new Date('2026-12-05T15:00:00.000Z'))).toEqual(checkOut);
      expect(departureDay(checkOut, null)).toEqual(checkOut);
    });
  });
});
