// app/(resident)/_layout.tsx
import { Tabs } from 'expo-router';
import {  Megaphone } from 'lucide-react-native';
import ProfileCircle from "@/components/icons/ProfileCircle";
import Mobile from "@/components/icons/Mobile";
import BookSaved from "@/components/icons/BookSaved";

export default function ResidentLayout() {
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
          height: 92,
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
        name="(tabs)/devices"
        options={{
          title: 'Devices',
          tabBarIcon: ({ color, size }) => <Mobile size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="(tabs)/guide"
        options={{
          title: 'Guide',
          tabBarIcon: ({ color, size }) => <BookSaved size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="(tabs)/announcements"
        options={{
          title: 'Updates',
          tabBarIcon: ({ color, size }) => <Megaphone size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="(tabs)/profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <ProfileCircle size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}