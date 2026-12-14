const { addMongoId } = require('../lib/helpers');

exports.formatResponse = (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => originalJson(addMongoId(body));
  next();
};
