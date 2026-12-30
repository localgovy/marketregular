const days = Number(process.env.REAL_CLOCK_SHIFT_DAYS ?? 0);
if (Number.isFinite(days) && days !== 0) {
  const shift = days * 86_400_000;
  const RealDate = Date;
  function ShiftedDate(...args) {
    if (new.target) {
      if (args.length === 0) return new RealDate(RealDate.now() + shift);
      return new RealDate(...args);
    }
    return new RealDate(RealDate.now() + shift).toString();
  }
  ShiftedDate.now = () => RealDate.now() + shift;
  ShiftedDate.parse = RealDate.parse.bind(RealDate);
  ShiftedDate.UTC = RealDate.UTC.bind(RealDate);
  ShiftedDate.prototype = RealDate.prototype;
  Object.setPrototypeOf(ShiftedDate, RealDate);
  globalThis.Date = ShiftedDate;
}
