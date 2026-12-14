import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';

// Catches render-time crashes and shows the error instead of a white screen.
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ componentStack: info?.componentStack || '' });
    console.error('App crashed:', error, info?.componentStack);
  }

  render() {
    const { error, componentStack } = this.state;
    if (!error) return this.props.children;

    return (
      <View style={styles.container}>
        <Text style={styles.title}>Something went wrong</Text>
        <ScrollView style={styles.errorBox}>
          <Text style={styles.errorText}>{String(error?.message || error)}</Text>
          {componentStack ? (
            <Text style={styles.stackText}>{componentStack}</Text>
          ) : null}
        </ScrollView>
        <TouchableOpacity style={styles.button} onPress={() => this.setState({ error: null, componentStack: '' })}>
          <Text style={styles.buttonText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#fff' },
  title: { fontSize: 20, fontWeight: 'bold', color: '#FF3B30', marginBottom: 16 },
  errorBox: { maxHeight: 220, alignSelf: 'stretch', backgroundColor: '#f5f5f5', borderRadius: 8, padding: 12, marginBottom: 20 },
  errorText: { fontSize: 13, color: '#333' },
  stackText: { fontSize: 10, color: '#888', marginTop: 10 },
  button: { backgroundColor: '#00A66B', paddingHorizontal: 28, paddingVertical: 12, borderRadius: 8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});

export default ErrorBoundary;
