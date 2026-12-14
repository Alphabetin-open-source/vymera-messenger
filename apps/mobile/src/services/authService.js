import api from './api';

export const sendOTP = async (countryCode, mobileNumber) => {
  try {
    console.log('Sending OTP request:', { countryCode, mobileNumber });
    console.log('API URL:', api.defaults.baseURL);
    
    const response = await api.post('/auth/send-otp', { countryCode, mobileNumber });
    console.log('OTP send response:', response);
    return response;
  } catch (error) {
    console.error('OTP sending error:', error);
    console.error('Error response:', error.response);
    console.error('Error message:', error.message);
    console.error('Error code:', error.code);
    
    // Provide user-friendly error message
    let errorMessage = 'Failed to send OTP';
    if (error.code === 'ECONNREFUSED') {
      errorMessage = 'Unable to connect to server. Please check:\n1. Server is running on your-server-address:5000\n2. Device is on same network\n3. Internet connection is stable';
    } else if (error.code === 'ETIMEDOUT') {
      errorMessage = 'Connection timeout. Please try again.';
    } else if (error.response?.data?.message) {
      errorMessage = error.response.data.message;
    }
    
    const enhancedError = new Error(errorMessage);
    enhancedError.code = error.code;
    enhancedError.response = error.response;
    throw enhancedError;
  }
};

export const verifyOTP = async (countryCode, mobileNumber, otp, device) => {
  try {
    console.log('Verifying OTP request:', { countryCode, mobileNumber, otp });
    const response = await api.post('/auth/verify-otp', {
      countryCode,
      mobileNumber,
      otp,
      termsAccepted: true,
      ...(device || {}),
    });
    console.log('OTP verify response:', response);
    return response;
  } catch (error) {
    console.error('OTP verification error:', error);
    console.error('Error response:', error.response);
    console.error('Error message:', error.message);
    throw error;
  }
};

export const resendOTP = async (countryCode, mobileNumber) => {
  return api.post('/auth/resend-otp', { countryCode, mobileNumber });
};

export const register = async (userData) => {
  return api.post('/auth/register', userData);
};

export const login = async (countryCode, mobileNumber, otp) => {
  console.log('authService.login - Sending request:', { countryCode, mobileNumber, otp });
  const response = await api.post('/auth/login', { countryCode, mobileNumber, otp });
  console.log('authService.login - Response:', response);
  return response;
};

export const logout = async () => {
  try {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const token = await AsyncStorage.getItem('@auth_token');
    const response = await api.post('/auth/logout', {}, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    return response;
  } catch (error) {
    console.error('Logout service error:', error);
    throw error;
  }
};

export const completeProfile = async (profileData) => {
  return api.post('/auth/complete-profile', profileData);
};

export const setSecurityPin = async (pin) => {
  return api.post('/auth/set-security-pin', { pin });
};

export const verifySecurityPin = async (pin) => {
  return api.post('/auth/verify-security-pin', { pin });
};

export const enable2FA = async (method) => {
  return api.post('/auth/2fa/enable', { method });
};

export const disable2FA = async () => {
  return api.post('/auth/2fa/disable');
};
