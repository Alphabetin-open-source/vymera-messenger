const { validationResult } = require('express-validator');

exports.validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }
  next();
};

exports.mobileNumberValidation = (req, res, next) => {
  const { countryCode, mobileNumber } = req.body;
  
  if (!countryCode || !mobileNumber) {
    return res.status(400).json({ success: false, message: 'Country code and mobile number are required' });
  }
  
  // Basic validation
  const phoneRegex = /^[0-9]{10,15}$/;
  if (!phoneRegex.test(mobileNumber.replace(/\s/g, ''))) {
    return res.status(400).json({ success: false, message: 'Invalid mobile number' });
  }
  
  next();
};
