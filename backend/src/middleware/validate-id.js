export function validateId(parameter = "id") {
  return (req, res, next) => {
    const id = Number(req.params[parameter]);
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: `Invalid ${parameter}.` });
    }
    req.params[parameter] = String(id);
    return next();
  };
}
