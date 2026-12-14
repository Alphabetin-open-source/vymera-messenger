const success = (res, payload = {}, statusCode = 200) => {
  const start = res.locals.startTime || Date.now();
  const responseTime = `${Date.now() - start}ms`;
  res.setHeader('X-Response-Time', responseTime);
  res.setHeader('Cache-Control', 'no-store');

  const { message = 'Success', data, ...rest } = payload;
  const body = {
    success: true,
    message,
    timestamp: new Date().toISOString(),
    responseTime,
    ...(data !== undefined ? { data } : {}),
    ...rest,
  };
  return res.status(statusCode).json(body);
};

const error = (res, message, statusCode = 500, errors = null) => {
  const start = res.locals.startTime || Date.now();
  const responseTime = `${Date.now() - start}ms`;
  res.setHeader('X-Response-Time', responseTime);

  const body = {
    success: false,
    message,
    timestamp: new Date().toISOString(),
    responseTime,
    ...(errors ? { errors } : {}),
  };
  return res.status(statusCode).json(body);
};

const paginated = (res, { message, items, key, page, limit, total }) => {
  return success(res, {
    message,
    [key]: items,
    pagination: {
      page,
      limit,
      total,
      hasMore: page * limit < total,
      totalPages: Math.ceil(total / limit),
    },
  });
};

module.exports = { success, error, paginated };
