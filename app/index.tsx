// app/index.tsx
import { Redirect } from 'expo-router';
import { useAuthStore } from '../store/authStore';
import { View, ActivityIndicator } from 'react-native';
import './global.css';

export default function Index() {
  const { isAuthenticated, user, isLoading } = useAuthStore();

  console.log('📍 Index.tsx:', { isAuthenticated, userRole: user?.role, isLoading });

  // Show loading while checking auth
  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#27C291' }}>
        <ActivityIndicator size="large" color="#FFFFFF" />
      </View>
    );
  }

  // Not authenticated - go to welcome
  if (!isAuthenticated) {
    return <Redirect href="/(auth)/welcome" />;
  }

  // Authenticated - redirect based on role
  if (user?.role === 'resident') {
    return <Redirect href="/(resident)/(tabs)/devices" />;
  }

  if (['bpso', 'bhert', 'firefighter', 'admin'].includes(user?.role || '')) {
    return <Redirect href="/(responder)/(tabs)/home" />;
  }

  // Fallback
  return <Redirect href="/(auth)/welcome" />;
}