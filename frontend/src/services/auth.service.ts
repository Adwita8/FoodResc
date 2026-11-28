import apiClient from './api';
import { ApiResponse, AuthResponse, User } from '../types';

export const authService = {
  /**
   * Authenticate with Google OAuth credential (sign-in or register)
   */
  async googleAuth(credential: string, role?: string, extraFields?: Record<string, unknown>): Promise<AuthResponse> {
    const response = await apiClient.post<ApiResponse<AuthResponse>>('/auth/google', {
      credential,
      role,
      ...extraFields,
    });
    return response.data.data;
  },

  /**
   * Log out current user and invalidate session
   */
  async logout(): Promise<void> {
    try {
      await apiClient.post('/auth/logout');
    } finally {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('user');
    }
  },

  /**
   * Refresh access token
   */
  async refreshToken(refreshToken: string): Promise<{ accessToken: string; refreshToken?: string }> {
    const response = await apiClient.post<ApiResponse<{ accessToken: string; refreshToken?: string }>>(
      '/auth/refresh',
      { refreshToken }
    );
    return response.data.data;
  },

  /**
   * Fetch current authenticated user's profile
   */
  async getMe(): Promise<User> {
    const response = await apiClient.get<ApiResponse<User>>('/auth/me');
    return response.data.data;
  },
};

export default authService;
