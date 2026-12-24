// src/services/axiosClient.js
import axios from 'axios';
import { store } from '../store';
import { logout } from '../store/slices/authSlice';
import { Alert } from 'react-native';


const axiosClient = axios.create({
    baseURL: process.env.EXPO_PUBLIC_API_URL,
    timeout: 15000,
    headers: {
        'Content-Type': 'application/json',
    },
});

// Request interceptor – attach token
axiosClient.interceptors.request.use(
    (config) => {
        const { token } = store.getState().auth;
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// Response interceptor – handle 401
axiosClient.interceptors.response.use(
    (response) => response,
    (error) => {
        const { status, data } = error.response ?? {};
        // `isLoggedIn` is false once the first response has logged out, so the message shows only once
        // (and the login screen keeps showing its own error for a suspended account).
        const suspended = data?.code === 'ACCOUNT_SUSPENDED' && store.getState().auth.isLoggedIn;
        if (status === 401 || suspended) {
            store.dispatch(logout());
        }
        if (suspended) {
            Alert.alert('Account suspended', data.message);
        }
        return Promise.reject(error);
    }
);

export default axiosClient;