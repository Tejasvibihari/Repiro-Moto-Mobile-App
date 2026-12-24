// src/hooks/useAccountCheck.js
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useSelector } from 'react-redux';
import axiosClient from '../services/axiosClient';

const POLL_MS = 60 * 1000;

/**
 * While logged in, asks the server whether the account may still be used: on launch, when the app
 * returns to the foreground and every minute. If an admin suspended it, axiosClient logs out and
 * shows the reason. Other failures (offline, older server) are ignored; the API enforces it anyway.
 */
export default function useAccountCheck() {
    const isLoggedIn = useSelector((state) => state.auth.isLoggedIn);

    useEffect(() => {
        if (!isLoggedIn) return undefined;
        const check = () => {
            if (AppState.currentState === 'active') axiosClient.get('/api/user/session').catch(() => { });
        };
        check();
        const timer = setInterval(check, POLL_MS);
        const sub = AppState.addEventListener('change', (next) => { if (next === 'active') check(); });
        return () => {
            clearInterval(timer);
            sub.remove();
        };
    }, [isLoggedIn]);
}
