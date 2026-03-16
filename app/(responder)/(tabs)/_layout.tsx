// app/(responder)/_layout.tsx
import { Tabs } from 'expo-router';
import ProfileCircle from "@/components/icons/ProfileCircle";
import Home from "@/components/icons/Home";
import Danger from "@/components/icons/Danger";
import Folder from "@/components/icons/Folder";
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ResponderLayout() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = 72 + insets.bottom;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#27C291',
        tabBarInactiveTintColor: '#9CA3AF',
        tabBarStyle: {
          backgroundColor: '#ffffff',
          borderTopWidth: 1,
          borderTopColor: '#F1F5F9',
          paddingTop: 15,
          paddingBottom: insets.bottom || 10,
          height: tabBarHeight,
          borderTopRightRadius: 20,
          borderTopLeftRadius: 20,
          position: 'absolute'
        },
        tabBarLabelStyle: {
          fontFamily: 'Poppins_500Medium',
          fontSize: 11,
        },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="emergency"
        options={{
          title: 'Emergency',
          tabBarIcon: ({ color, size }) => <Danger size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'Reports',
          tabBarIcon: ({ color, size }) => <Folder size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <ProfileCircle size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}